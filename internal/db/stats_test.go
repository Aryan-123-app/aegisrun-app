package db

import (
	"testing"
	"time"

	"aegisrun/internal/models"
)

func TestComputeStreaks(t *testing.T) {
	day := func(y int, m time.Month, d int) time.Time {
		return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
	}
	today := day(2026, time.December, 28)

	cur, max := computeStreaks(nil, today)
	if cur != 0 || max != 0 {
		t.Fatalf("empty days: got (%d, %d), want (0, 0)", cur, max)
	}

	// Historical 4-day streak + current 2-day streak ending yesterday.
	days := []time.Time{
		day(2026, time.November, 1),
		day(2026, time.November, 2),
		day(2026, time.November, 3),
		day(2026, time.November, 4),
		day(2026, time.December, 26),
		day(2026, time.December, 27),
	}
	cur, max = computeStreaks(days, today)
	if cur != 2 || max != 4 {
		t.Fatalf("streak ending yesterday: got (%d, %d), want (2, 4)", cur, max)
	}

	// Broken current streak (last active 3 days ago).
	stale := []time.Time{
		day(2026, time.December, 23),
		day(2026, time.December, 24),
		day(2026, time.December, 25),
	}
	cur, max = computeStreaks(stale, today)
	if cur != 0 || max != 3 {
		t.Fatalf("stale streak: got (%d, %d), want (0, 3)", cur, max)
	}
}

func TestAddDifficultyCount(t *testing.T) {
	var dc models.DifficultyCounts
	addDifficultyCount(&dc, "Easy", 2)
	addDifficultyCount(&dc, "medium", 1)
	addDifficultyCount(&dc, "HARD", 3)
	if dc.Easy != 2 || dc.Medium != 1 || dc.Hard != 3 || dc.Total != 6 {
		t.Fatalf("unexpected difficulty counts: %+v", dc)
	}
}

