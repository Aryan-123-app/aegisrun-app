package main

import (
	"context"
	"fmt"
	"os"
	"strings"
	"time"

	"aegisrun/internal/judge"
	"aegisrun/internal/models"
	"aegisrun/internal/sandbox"
)

type testCaseResult struct {
	name    string
	passed  bool
	detail  string
	elapsed time.Duration
}

func main() {
	fmt.Println("=== AegisRun Phase 1 Sandbox Verification ===")

	runner, err := sandbox.NewRunner(sandbox.Config{})
	if err != nil {
		fmt.Fprintf(os.Stderr, "[FATAL] Failed to initialize Docker sandbox runner: %v\n", err)
		os.Exit(1)
	}
	defer runner.Close()

	pingCtx, pingCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer pingCancel()
	if err := runner.Ping(pingCtx); err != nil {
		fmt.Fprintf(os.Stderr, "[FATAL] %v\n", err)
		fmt.Fprintln(os.Stderr, "Ensure Docker Desktop / Engine is running and pull the required images:")
		fmt.Fprintln(os.Stderr, "  docker pull python:3.11-alpine")
		fmt.Fprintln(os.Stderr, "  docker pull gcc:13-bookworm")
		fmt.Fprintln(os.Stderr, "  docker pull eclipse-temurin:17-alpine")
		fmt.Fprintln(os.Stderr, "  docker build -t aegisrun-go:1.22-alpine -f docker/go-sandbox.Dockerfile docker")
		os.Exit(1)
	}

	grader := judge.NewGrader(runner)
	var results []testCaseResult

	runTest := func(name string, fn func(context.Context) (bool, string)) {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		start := time.Now()
		ok, detail := fn(ctx)
		elapsed := time.Since(start)
		status := "PASS"
		if !ok {
			status = "FAIL"
		}
		fmt.Printf("[%s] %-36s (%4dms) %s\n", status, name, elapsed.Milliseconds(), detail)
		results = append(results, testCaseResult{name: name, passed: ok, detail: detail, elapsed: elapsed})
	}

	// 1. Python basic I/O & stdout/stderr demuxing
	runTest("Python: Hello + stdin + stderr demux", func(ctx context.Context) (bool, string) {
		res, err := runner.Execute(ctx, models.ExecutionRequest{
			Language:   models.LanguagePython,
			SourceCode: "import sys\nname = sys.stdin.read().strip()\nprint(f'Hello, {name}!')\nprint('diag', file=sys.stderr)\n",
			Stdin:      "AegisRun\n",
		})
		if err != nil {
			return false, err.Error()
		}
		ok := res.ExitCode == 0 && strings.TrimSpace(res.Stdout) == "Hello, AegisRun!" && strings.TrimSpace(res.Stderr) == "diag"
		return ok, fmt.Sprintf("exit=%d stdout=%q stderr=%q mem=%.1fMB", res.ExitCode, strings.TrimSpace(res.Stdout), strings.TrimSpace(res.Stderr), bytesToMB(res.MemoryBytes))
	})

	// 2. Shell injection safety via Base64 payload encoding
	runTest("Python: Shell injection in stdin", func(ctx context.Context) (bool, string) {
		payload := "'; echo PWNED; $(id) `uname -a`"
		res, err := runner.Execute(ctx, models.ExecutionRequest{
			Language:   models.LanguagePython,
			SourceCode: "import sys\nprint(sys.stdin.read(), end='')\n",
			Stdin:      payload,
		})
		if err != nil {
			return false, err.Error()
		}
		ok := res.ExitCode == 0 && res.Stdout == payload
		return ok, fmt.Sprintf("exit=%d exact_match=%v", res.ExitCode, res.Stdout == payload)
	})

	// 3. Hard 3s execution timeout (infinite loop)
	runTest("Python: Infinite loop -> TLE", func(ctx context.Context) (bool, string) {
		res, err := runner.Execute(ctx, models.ExecutionRequest{
			Language:   models.LanguagePython,
			SourceCode: "while True:\n    pass\n",
		})
		if err != nil {
			return false, err.Error()
		}
		return res.TimedOut, fmt.Sprintf("timed_out=%v dur=%dms", res.TimedOut, res.DurationMs)
	})

	// 4. Zero network access
	runTest("Python: Network isolation", func(ctx context.Context) (bool, string) {
		code := "import socket\ntry:\n    s = socket.create_connection(('1.1.1.1', 53), timeout=1)\n    print('LEAKED')\nexcept Exception as e:\n    print('BLOCKED:' + type(e).__name__)\n"
		res, err := runner.Execute(ctx, models.ExecutionRequest{
			Language:   models.LanguagePython,
			SourceCode: code,
		})
		if err != nil {
			return false, err.Error()
		}
		ok := res.ExitCode == 0 && strings.HasPrefix(strings.TrimSpace(res.Stdout), "BLOCKED:")
		return ok, fmt.Sprintf("stdout=%q", strings.TrimSpace(res.Stdout))
	})

	// 5. Fork bomb protection (PidsLimit: 50)
	runTest("Python: Fork bomb neutralized", func(ctx context.Context) (bool, string) {
		code := "import os, time\nspawned = 0\nfor _ in range(100):\n    try:\n        pid = os.fork()\n        if pid == 0:\n            time.sleep(2)\n            os._exit(0)\n        spawned += 1\n    except OSError:\n        print(f'BLOCKED_AT:{spawned}')\n        break\n"
		res, err := runner.Execute(ctx, models.ExecutionRequest{
			Language:   models.LanguagePython,
			SourceCode: code,
		})
		if err != nil {
			return false, err.Error()
		}
		ok := strings.Contains(res.Stdout, "BLOCKED_AT:")
		return ok, fmt.Sprintf("exit=%d stdout=%q", res.ExitCode, strings.TrimSpace(res.Stdout))
	})

	// 6. Memory ceiling (128 MB hard limit, swap disabled)
	runTest("Python: Memory bomb -> OOMKilled", func(ctx context.Context) (bool, string) {
		res, err := runner.Execute(ctx, models.ExecutionRequest{
			Language:   models.LanguagePython,
			SourceCode: "x = bytearray(256 * 1024 * 1024)\nprint(len(x))\n",
		})
		if err != nil {
			return false, err.Error()
		}
		ok := res.OOMKilled || (res.ExitCode != 0 && strings.Contains(res.Stderr, "MemoryError"))
		return ok, fmt.Sprintf("oom=%v exit=%d mem=%.1fMB", res.OOMKilled, res.ExitCode, bytesToMB(res.MemoryBytes))
	})

	// 7. C++ compile + execute + multi-test grading
	runTest("C++: Multi-test A+B judge -> AC", func(ctx context.Context) (bool, string) {
		cppCode := "#include <iostream>\nint main() { long long a, b; if (std::cin >> a >> b) std::cout << (a + b) << '\\n'; return 0; }\n"
		sub := models.Submission{
			ID:         "test-cpp-ab",
			Language:   models.LanguageCPP,
			SourceCode: cppCode,
			TestCases: []models.TestCase{
				{ID: 1, Input: "2 3\n", ExpectedOutput: "5"},
				{ID: 2, Input: "-10 25\n", ExpectedOutput: "15"},
				{ID: 3, Input: "1000000000 2000000000\n", ExpectedOutput: "3000000000", Hidden: true},
			},
		}
		jr, err := grader.Grade(ctx, sub, judge.Options{StopOnFirstFailure: true})
		if err != nil {
			return false, err.Error()
		}
		ok := jr.Verdict == models.VerdictAccepted && jr.PassedCount == 3
		return ok, fmt.Sprintf("verdict=%s passed=%d/%d compile=%dms max_run=%dms mem=%.1fMB", jr.Verdict, jr.PassedCount, jr.TotalCount, jr.CompileDurationMs, jr.MaxDurationMs, bytesToMB(jr.PeakMemoryBytes))
	})

	// 8. C++ compilation error
	runTest("C++: Syntax error -> CE", func(ctx context.Context) (bool, string) {
		sub := models.Submission{
			ID:         "test-cpp-ce",
			Language:   models.LanguageCPP,
			SourceCode: "int main() { invalid syntax }",
			TestCases:  []models.TestCase{{ID: 1, Input: "", ExpectedOutput: ""}},
		}
		jr, err := grader.Grade(ctx, sub, judge.Options{})
		if err != nil {
			return false, err.Error()
		}
		return jr.Verdict == models.VerdictCompilationError, fmt.Sprintf("verdict=%s compile=%dms", jr.Verdict, jr.CompileDurationMs)
	})

	// 9. Java compile + execute + multi-test grading (JVM capped inside 128 MB cgroup)
	runTest("Java: Multi-test A+B judge -> AC", func(ctx context.Context) (bool, string) {
		javaCode := "import java.util.Scanner;\npublic class Main {\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    if (sc.hasNextLong()) {\n      long a = sc.nextLong();\n      long b = sc.nextLong();\n      System.out.println(a + b);\n    }\n  }\n}\n"
		sub := models.Submission{
			ID:         "test-java-ab",
			Language:   models.LanguageJava,
			SourceCode: javaCode,
			TestCases: []models.TestCase{
				{ID: 1, Input: "19 23\n", ExpectedOutput: "42"},
				{ID: 2, Input: "-100 250\n", ExpectedOutput: "150", Hidden: true},
			},
		}
		jr, err := grader.Grade(ctx, sub, judge.Options{StopOnFirstFailure: true})
		if err != nil {
			return false, err.Error()
		}
		ok := jr.Verdict == models.VerdictAccepted && jr.PassedCount == 2
		return ok, fmt.Sprintf("verdict=%s passed=%d/%d compile=%dms max_run=%dms mem=%.1fMB", jr.Verdict, jr.PassedCount, jr.TotalCount, jr.CompileDurationMs, jr.MaxDurationMs, bytesToMB(jr.PeakMemoryBytes))
	})

	// 10. Go compile + execute + multi-test grading
	runTest("Go: Multi-test A+B judge -> AC", func(ctx context.Context) (bool, string) {
		goCode := "package main\nimport \"fmt\"\nfunc main() { var a, b int64; if _, err := fmt.Scan(&a, &b); err == nil { fmt.Println(a + b) } }\n"
		sub := models.Submission{
			ID:         "test-go-ab",
			Language:   models.LanguageGo,
			SourceCode: goCode,
			TestCases: []models.TestCase{
				{ID: 1, Input: "11 31\n", ExpectedOutput: "42"},
				{ID: 2, Input: "-5 5\n", ExpectedOutput: "0"},
			},
		}
		jr, err := grader.Grade(ctx, sub, judge.Options{StopOnFirstFailure: true})
		if err != nil {
			return false, err.Error()
		}
		ok := jr.Verdict == models.VerdictAccepted && jr.PassedCount == 2
		return ok, fmt.Sprintf("verdict=%s passed=%d/%d compile=%dms max_run=%dms mem=%.1fMB", jr.Verdict, jr.PassedCount, jr.TotalCount, jr.CompileDurationMs, jr.MaxDurationMs, bytesToMB(jr.PeakMemoryBytes))
	})

	passed := 0
	for _, r := range results {
		if r.passed {
			passed++
		}
	}
	fmt.Printf("\nSummary: %d/%d sandbox verification checks passed.\n", passed, len(results))
	if passed != len(results) {
		os.Exit(1)
	}
}

func bytesToMB(b uint64) float64 {
	return float64(b) / (1024.0 * 1024.0)
}

