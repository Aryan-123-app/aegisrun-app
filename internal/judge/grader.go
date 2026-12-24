package judge

import (
	"context"
	"fmt"
	"strings"
	"time"

	"aegisrun/internal/models"
	"aegisrun/internal/sandbox"
)

// BatchExecutor abstracts the sandbox runner for automated grading and unit testing.
type BatchExecutor interface {
	ExecuteBatch(ctx context.Context, lang models.Language, sourceCode string, stdins []string, opts sandbox.BatchOptions) (*sandbox.BatchResult, error)
}

// Options configures grading behavior for a submission.
type Options struct {
	ExecTimeout        time.Duration
	CompileTimeout     time.Duration
	StopOnFirstFailure bool
}

// Grader runs user submissions against test cases and computes structured verdicts.
type Grader struct {
	executor BatchExecutor
}

// NewGrader constructs a Grader backed by the given BatchExecutor (typically *sandbox.Runner).
func NewGrader(executor BatchExecutor) *Grader {
	return &Grader{executor: executor}
}

// Grade evaluates a submission against all provided test cases and returns the aggregated verdict.
func (g *Grader) Grade(ctx context.Context, sub models.Submission, opts Options) (*models.JudgeResult, error) {
	if len(sub.TestCases) == 0 {
		return nil, fmt.Errorf("submission %q has no test cases to evaluate", sub.ID)
	}

	result := &models.JudgeResult{
		SubmissionID: sub.ID,
		Language:     sub.Language,
		Verdict:      models.VerdictAccepted,
		TotalCount:   len(sub.TestCases),
		TestResults:  make([]models.TestCaseResult, 0, len(sub.TestCases)),
	}

	stdins := make([]string, len(sub.TestCases))
	for i, tc := range sub.TestCases {
		stdins[i] = tc.Input
	}

	batchOpts := sandbox.BatchOptions{
		ExecTimeout:    opts.ExecTimeout,
		CompileTimeout: opts.CompileTimeout,
		ShouldStop: func(idx int, execRes models.ExecutionResult) bool {
			if !opts.StopOnFirstFailure {
				return false
			}
			v := classifyExecution(execRes, sub.TestCases[idx].ExpectedOutput)
			return v != models.VerdictAccepted
		},
	}

	batch, err := g.executor.ExecuteBatch(ctx, sub.Language, sub.SourceCode, stdins, batchOpts)
	if err != nil {
		result.Verdict = models.VerdictInternalError
		result.ErrorMessage = err.Error()
		return result, err
	}

	result.CompileDurationMs = batch.CompileDurationMs

	if batch.CompileError {
		if batch.CompileTimedOut {
			result.Verdict = models.VerdictTimeLimitExceeded
		} else {
			result.Verdict = models.VerdictCompilationError
		}
		result.CompileOutput = batch.CompileOutput
		return result, nil
	}

	firstFailure := models.Verdict("")
	for i, execRes := range batch.Results {
		tc := sub.TestCases[i]
		tcVerdict := classifyExecution(execRes, tc.ExpectedOutput)
		passed := tcVerdict == models.VerdictAccepted

		if passed {
			result.PassedCount++
		} else if firstFailure == "" {
			firstFailure = tcVerdict
		}

		if execRes.DurationMs > result.MaxDurationMs {
			result.MaxDurationMs = execRes.DurationMs
		}
		result.TotalDurationMs += execRes.DurationMs
		if execRes.MemoryBytes > result.PeakMemoryBytes {
			result.PeakMemoryBytes = execRes.MemoryBytes
		}

		tcResult := models.TestCaseResult{
			TestCaseID:  tc.ID,
			Verdict:     tcVerdict,
			Passed:      passed,
			Hidden:      tc.Hidden,
			ExitCode:    execRes.ExitCode,
			DurationMs:  execRes.DurationMs,
			MemoryBytes: execRes.MemoryBytes,
		}
		if !tc.Hidden {
			tcResult.Stdout = execRes.Stdout
			tcResult.Stderr = execRes.Stderr
			tcResult.ExpectedOutput = tc.ExpectedOutput
		}

		result.TestResults = append(result.TestResults, tcResult)
	}

	if firstFailure != "" {
		result.Verdict = firstFailure
	} else if result.PassedCount != result.TotalCount {
		result.Verdict = models.VerdictInternalError
	}

	return result, nil
}

// classifyExecution determines the verdict of a single test case execution.
func classifyExecution(res models.ExecutionResult, expected string) models.Verdict {
	switch {
	case res.CompileError:
		return models.VerdictCompilationError
	case res.TimedOut:
		return models.VerdictTimeLimitExceeded
	case res.OOMKilled:
		return models.VerdictMemoryLimitExceeded
	case res.ExitCode != 0:
		return models.VerdictRuntimeError
	case NormalizeOutput(res.Stdout) == NormalizeOutput(expected):
		return models.VerdictAccepted
	default:
		return models.VerdictWrongAnswer
	}
}

// NormalizeOutput standardizes line endings and trims trailing whitespace per line and overall
// so judge comparisons match standard competitive-programming conventions.
func NormalizeOutput(s string) string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	lines := strings.Split(s, "\n")
	for i, line := range lines {
		lines[i] = strings.TrimRight(line, " \t")
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}

