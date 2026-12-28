import { DifficultyCounts, HistoryEntry, Problem, UserStats } from '../types';

function toUTCDateKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseUTCDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
}

function addDifficulty(dc: DifficultyCounts, difficulty: string) {
  switch (difficulty.trim().toLowerCase()) {
    case 'easy':
      dc.easy += 1;
      break;
    case 'medium':
      dc.medium += 1;
      break;
    case 'hard':
      dc.hard += 1;
      break;
    default:
      break;
  }
  dc.total += 1;
}

/**
 * Computes LeetCode-style points, streaks, and daily activity from local browser state
 * when the user is browsing as a guest (or before server stats arrive).
 */
export function computeLocalStats(
  problems: Problem[],
  solvedIds: Set<string>,
  history: HistoryEntry[],
): UserStats {
  const totalByDiff: DifficultyCounts = { easy: 0, medium: 0, hard: 0, total: 0 };
  const solvedByDiff: DifficultyCounts = { easy: 0, medium: 0, hard: 0, total: 0 };

  for (const p of problems) {
    addDifficulty(totalByDiff, p.difficulty);
    if (solvedIds.has(p.id)) {
      addDifficulty(solvedByDiff, p.difficulty);
    }
  }

  const byDay = new Map<string, { count: number; accepted: number }>();
  let totalSubmissions = 0;
  let acceptedSubmissions = 0;

  for (const entry of history) {
    if (entry.mode !== 'submit') continue;
    totalSubmissions += 1;
    const isAcc = entry.result.verdict === 'Accepted';
    if (isAcc) acceptedSubmissions += 1;
    const dt = new Date(entry.created_at);
    if (Number.isNaN(dt.getTime())) continue;
    const key = toUTCDateKey(dt);
    const prev = byDay.get(key) ?? { count: 0, accepted: 0 };
    byDay.set(key, { count: prev.count + 1, accepted: prev.accepted + (isAcc ? 1 : 0) });
  }

  const sortedKeys = Array.from(byDay.keys()).sort();
  const sortedDates = sortedKeys.map(parseUTCDate);

  const now = new Date();
  const todayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const yearCutoff = new Date(todayUTC);
  yearCutoff.setUTCDate(yearCutoff.getUTCDate() - 365);

  let maxStreak = 0;
  let currentStreak = 0;
  if (sortedDates.length > 0) {
    let run = 1;
    maxStreak = 1;
    for (let i = 1; i < sortedDates.length; i++) {
      const diff = Math.round((sortedDates[i].getTime() - sortedDates[i - 1].getTime()) / 86_400_000);
      if (diff === 1) {
        run += 1;
        if (run > maxStreak) maxStreak = run;
      } else if (diff > 1) {
        run = 1;
      }
    }
    const last = sortedDates[sortedDates.length - 1];
    const daysSinceLast = Math.round((todayUTC.getTime() - last.getTime()) / 86_400_000);
    if (daysSinceLast <= 1) {
      currentStreak = 1;
      for (let i = sortedDates.length - 2; i >= 0; i--) {
        const diff = Math.round((sortedDates[i + 1].getTime() - sortedDates[i].getTime()) / 86_400_000);
        if (diff === 1) currentStreak += 1;
        else if (diff > 1) break;
      }
    }
  }

  let submissionsPastYear = 0;
  const dailyCounts = sortedKeys
    .filter((k) => parseUTCDate(k) >= yearCutoff)
    .map((date) => {
      const item = byDay.get(date)!;
      submissionsPastYear += item.count;
      return { date, count: item.count, accepted: item.accepted };
    });

  const totalActiveDays = sortedKeys.length;
  const solvedPoints = solvedByDiff.easy * 10 + solvedByDiff.medium * 25 + solvedByDiff.hard * 50;
  const activityPoints = totalActiveDays * 5;

  return {
    total_points: solvedPoints + activityPoints,
    solved_points: solvedPoints,
    activity_points: activityPoints,
    total_submissions: totalSubmissions,
    accepted_submissions: acceptedSubmissions,
    total_active_days: totalActiveDays,
    current_streak: currentStreak,
    max_streak: maxStreak,
    solved_by_difficulty: solvedByDiff,
    total_by_difficulty: totalByDiff,
    daily_counts: dailyCounts,
    submissions_past_year: submissionsPastYear,
  };
}

