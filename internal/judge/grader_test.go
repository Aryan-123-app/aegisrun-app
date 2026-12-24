package judge

import (
	"context"
	"testing"

	"aegisrun/internal/models"
	"aegisrun/internal/sandbox"
)

type mockExecutor struct {
	batch *sandbox.BatchResult
	err   error
}

func (m *mockExecutor) ExecuteBatch(_ context.Context, _ models.Language, _ string, stdins []string, opts sandbox.BatchOptions) (*sandbox.BatchResult, error) {
	if m.err != nil {
		return nil, m.err
	}
	if m.batch.CompileError {
		return m.batch, nil
	}
	out := &sandbox.BatchResult{
		CompileDurationMs: m.batch.CompileDurationMs,
		Results:           make([]models.ExecutionResult, 0, len(stdins)),
	}
	for i := range stdins {
		res := m.batch.Results[i]
		out.Results = append(out.Results, res)
		if opts.ShouldStop != nil && opts.ShouldStop(i, res) {
			break
		}
	}
	return out, nil
}

func TestNormalizeOutput(t *testing.T) {
	got := NormalizeOutput("42   \r\nhello\t \r\n\n")
	want := "42\nhello"
	if got != want {
		t.Errorf("NormalizeOutput = %q, want %q", got, want)
	}
}

func TestGraderAcceptedAndHiddenRedaction(t *testing.T) {
	g := NewGrader(&mockExecutor{
		batch: &sandbox.BatchResult{
			CompileDurationMs: 120,
			Results: []models.ExecutionResult{
				{Stdout: "3\n", ExitCode: 0, DurationMs: 10, MemoryBytes: 1024},
				{Stdout: "15  \r\n", ExitCode: 0, DurationMs: 25, MemoryBytes: 4096},
			},
		},
	})

	sub := models.Submission{
		ID:       "sub-1",
		Language: models.LanguageCPP,
		TestCases: []models.TestCase{
			{ID: 1, Input: "1 2\n", ExpectedOutput: "3"},
			{ID: 2, Input: "7 8\n", ExpectedOutput: "15", Hidden: true},
		},
	}

	res, err := g.Grade(context.Background(), sub, Options{})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.Verdict != models.VerdictAccepted {
		t.Errorf("verdict = %q, want Accepted", res.Verdict)
	}
	if res.PassedCount != 2 || res.TotalCount != 2 {
		t.Errorf("counts = %d/%d, want 2/2", res.PassedCount, res.TotalCount)
	}
	if res.PeakMemoryBytes != 4096 {
		t.Errorf("PeakMemoryBytes = %d, want 4096", res.PeakMemoryBytes)
	}
	if res.MaxDurationMs != 25 || res.TotalDurationMs != 35 {
		t.Errorf("durations max=%d total=%d, want 25/35", res.MaxDurationMs, res.TotalDurationMs)
	}
	if res.TestResults[1].Stdout != "" || res.TestResults[1].ExpectedOutput != "" {
		t.Errorf("hidden test case output must be redacted, got %+v", res.TestResults[1])
	}
}

func TestGraderVerdictClassification(t *testing.T) {
	tests := []struct {
		name        string
		batch       *sandbox.BatchResult
		wantVerdict models.Verdict
		wantPassed  int
	}{
		{
			name: "compilation error",
			batch: &sandbox.BatchResult{
				CompileError:  true,
				CompileOutput: "error: expected ';'",
			},
			wantVerdict: models.VerdictCompilationError,
			wantPassed:  0,
		},
		{
			name: "compile timeout",
			batch: &sandbox.BatchResult{
				CompileError:    true,
				CompileTimedOut: true,
				CompileOutput:   "Compilation timed out",
			},
			wantVerdict: models.VerdictTimeLimitExceeded,
			wantPassed:  0,
		},
		{
			name: "wrong answer",
			batch: &sandbox.BatchResult{
				Results: []models.ExecutionResult{
					{Stdout: "99", ExitCode: 0},
				},
			},
			wantVerdict: models.VerdictWrongAnswer,
			wantPassed:  0,
		},
		{
			name: "time limit exceeded",
			batch: &sandbox.BatchResult{
				Results: []models.ExecutionResult{
					{TimedOut: true, ExitCode: -1},
				},
			},
			wantVerdict: models.VerdictTimeLimitExceeded,
			wantPassed:  0,
		},
		{
			name: "memory limit exceeded",
			batch: &sandbox.BatchResult{
				Results: []models.ExecutionResult{
					{OOMKilled: true, ExitCode: 137},
				},
			},
			wantVerdict: models.VerdictMemoryLimitExceeded,
			wantPassed:  0,
		},
		{
			name: "runtime error",
			batch: &sandbox.BatchResult{
				Results: []models.ExecutionResult{
					{Stderr: "ZeroDivisionError", ExitCode: 1},
				},
			},
			wantVerdict: models.VerdictRuntimeError,
			wantPassed:  0,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			g := NewGrader(&mockExecutor{batch: tc.batch})
			sub := models.Submission{
				ID:       "sub-test",
				Language: models.LanguagePython,
				TestCases: []models.TestCase{
					{ID: 1, Input: "1\n", ExpectedOutput: "2"},
				},
			}
			res, err := g.Grade(context.Background(), sub, Options{})
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if res.Verdict != tc.wantVerdict {
				t.Errorf("verdict = %q, want %q", res.Verdict, tc.wantVerdict)
			}
			if res.PassedCount != tc.wantPassed {
				t.Errorf("passed = %d, want %d", res.PassedCount, tc.wantPassed)
			}
		})
	}
}

func TestGraderStopOnFirstFailure(t *testing.T) {
	g := NewGrader(&mockExecutor{
		batch: &sandbox.BatchResult{
			Results: []models.ExecutionResult{
				{Stdout: "wrong", ExitCode: 0},
				{Stdout: "2", ExitCode: 0},
			},
		},
	})
	sub := models.Submission{
		ID:       "sub-stop",
		Language: models.LanguagePython,
		TestCases: []models.TestCase{
			{ID: 1, Input: "1\n", ExpectedOutput: "1"},
			{ID: 2, Input: "2\n", ExpectedOutput: "2"},
		},
	}

	res, err := g.Grade(context.Background(), sub, Options{StopOnFirstFailure: true})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(res.TestResults) != 1 {
		t.Errorf("expected StopOnFirstFailure to halt after 1 test case, ran %d", len(res.TestResults))
	}
	if res.Verdict != models.VerdictWrongAnswer {
		t.Errorf("verdict = %q, want Wrong Answer", res.Verdict)
	}
}

