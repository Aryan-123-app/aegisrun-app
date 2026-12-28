import { useEffect, useMemo, useState } from 'react';
import { Award, Calendar, Flame, LogIn, RefreshCw, Trophy, X } from 'lucide-react';
import { DailyActivity, User, UserStats } from '../types';

interface ActivityModalProps {
  open: boolean;
  stats: UserStats;
  user: User | null;
  loading?: boolean;
  onRefresh?: () => void;
  onOpenAuth: () => void;
  onClose: () => void;
}

interface DayCell {
  dateKey: string;
  date: Date;
  count: number;
  accepted: number;
  inRange: boolean;
}

interface MonthBlock {
  label: string;
  key: string;
  weeks: DayCell[][];
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toUTCKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function formatReadableDate(d: Date): string {
  return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function getIntensityColor(count: number): string {
  if (count <= 0) return '#262930';
  if (count === 1) return '#0e4429';
  if (count <= 3) return '#006d32';
  if (count <= 5) return '#26a641';
  return '#39d353';
}

/**
 * Builds month-separated calendar blocks for the past 12 months (matching LeetCode's heatmap layout).
 */
function buildMonthBlocks(dailyCounts: DailyActivity[]): MonthBlock[] {
  const map = new Map<string, DailyActivity>();
  for (const d of dailyCounts) {
    map.set(d.date, d);
  }

  const now = new Date();
  const todayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startMonth = new Date(Date.UTC(todayUTC.getUTCFullYear(), todayUTC.getUTCMonth() - 11, 1));

  const blocks: MonthBlock[] = [];
  for (let m = 0; m < 12; m++) {
    const first = new Date(Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + m, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    const weeks: DayCell[][] = [];
    let currentWeek: DayCell[] = [];

    // Pad leading days before the 1st of the month so Sunday aligns to row 0.
    for (let pad = 0; pad < first.getUTCDay(); pad++) {
      currentWeek.push({
        dateKey: '',
        date: first,
        count: 0,
        accepted: 0,
        inRange: false,
      });
    }

    for (let dayNum = 1; dayNum <= last.getUTCDate(); dayNum++) {
      const dt = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), dayNum));
      const key = toUTCKey(dt);
      const activity = map.get(key);
      const future = dt > todayUTC;
      currentWeek.push({
        dateKey: key,
        date: dt,
        count: activity?.count ?? 0,
        accepted: activity?.accepted ?? 0,
        inRange: !future,
      });
      if (currentWeek.length === 7) {
        weeks.push(currentWeek);
        currentWeek = [];
      }
    }

    if (currentWeek.length > 0) {
      while (currentWeek.length < 7) {
        currentWeek.push({
          dateKey: '',
          date: last,
          count: 0,
          accepted: 0,
          inRange: false,
        });
      }
      weeks.push(currentWeek);
    }

    blocks.push({
      label: MONTH_NAMES[first.getUTCMonth()],
      key: `${first.getUTCFullYear()}-${first.getUTCMonth()}`,
      weeks,
    });
  }

  return blocks;
}

function SolvedDonut({
  easy,
  medium,
  hard,
  total,
}: {
  easy: number;
  medium: number;
  hard: number;
  total: number;
}) {
  const size = 112;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const denom = Math.max(total, 1);

  const easyLen = (easy / denom) * circ;
  const medLen = (medium / denom) * circ;
  const hardLen = (hard / denom) * circ;
  const solvedTotal = easy + medium + hard;

  return (
    <div className="relative w-[112px] h-[112px] shrink-0">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#2c3038"
          strokeWidth={stroke}
        />
        {easyLen > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="#22c55e"
            strokeWidth={stroke}
            strokeDasharray={`${easyLen} ${circ}`}
            strokeDashoffset={0}
            strokeLinecap="round"
          />
        )}
        {medLen > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={stroke}
            strokeDasharray={`${medLen} ${circ}`}
            strokeDashoffset={-easyLen}
            strokeLinecap="round"
          />
        )}
        {hardLen > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="#f43f5e"
            strokeWidth={stroke}
            strokeDasharray={`${hardLen} ${circ}`}
            strokeDashoffset={-(easyLen + medLen)}
            strokeLinecap="round"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-xl font-bold text-white leading-none tabular-nums">
          {solvedTotal}
          <span className="text-xs font-normal text-slate-500">/{total}</span>
        </div>
        <div className="text-[10px] font-medium text-slate-400 mt-1">Solved</div>
      </div>
    </div>
  );
}

export function ActivityModal({
  open,
  stats,
  user,
  loading = false,
  onRefresh,
  onOpenAuth,
  onClose,
}: ActivityModalProps) {
  const [hovered, setHovered] = useState<DayCell | null>(null);

  const monthBlocks = useMemo(() => buildMonthBlocks(stats.daily_counts), [stats.daily_counts]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const acceptanceRate =
    stats.total_submissions > 0
      ? Math.round((stats.accepted_submissions / stats.total_submissions) * 100)
      : 0;

  const diffRows = [
    {
      label: 'Easy',
      solved: stats.solved_by_difficulty.easy,
      total: stats.total_by_difficulty.easy,
      pts: '+10 pts',
      textColor: 'text-emerald-400',
      barBg: 'bg-emerald-500',
      trackBg: 'bg-emerald-500/15',
    },
    {
      label: 'Med.',
      solved: stats.solved_by_difficulty.medium,
      total: stats.total_by_difficulty.medium,
      pts: '+25 pts',
      textColor: 'text-amber-400',
      barBg: 'bg-amber-500',
      trackBg: 'bg-amber-500/15',
    },
    {
      label: 'Hard',
      solved: stats.solved_by_difficulty.hard,
      total: stats.total_by_difficulty.hard,
      pts: '+50 pts',
      textColor: 'text-rose-400',
      barBg: 'bg-rose-500',
      trackBg: 'bg-rose-500/15',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-[780px] max-h-[90vh] overflow-y-auto rounded-2xl border border-obsidian-700 bg-obsidian-850 shadow-2xl animate-fade-up">
        {/* Header */}
        <div className="px-5 py-4 border-b border-obsidian-700/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.username}
                className="w-9 h-9 rounded-lg object-cover border border-obsidian-700"
              />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-amber-500/25 via-emerald-500/20 to-cyan-500/25 border border-obsidian-600 flex items-center justify-center text-sm font-semibold text-white uppercase">
                {user ? user.username.slice(0, 1) : <Trophy className="w-4 h-4 text-amber-300" />}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white flex items-center gap-2 truncate">
                <span className="truncate">{user ? user.username : 'Your Progress'}</span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300">
                  {stats.total_points} pts
                </span>
              </div>
              <div className="text-[11px] text-slate-400">
                {user ? 'Synced submission activity & points' : 'Local browser activity (sign in to sync)'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {user && onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                title="Refresh stats"
                className="w-8 h-8 rounded-lg border border-obsidian-700/70 bg-obsidian-800 hover:bg-obsidian-750 text-slate-300 inline-flex items-center justify-center disabled:opacity-50 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              className="w-8 h-8 rounded-lg border border-obsidian-700/70 bg-obsidian-800 hover:bg-obsidian-750 text-slate-300 inline-flex items-center justify-center transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Top Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Solved Donut Card */}
            <div className="rounded-xl border border-obsidian-700/80 bg-obsidian-900/70 p-4 flex items-center gap-5">
              <SolvedDonut
                easy={stats.solved_by_difficulty.easy}
                medium={stats.solved_by_difficulty.medium}
                hard={stats.solved_by_difficulty.hard}
                total={stats.total_by_difficulty.total}
              />
              <div className="flex-1 space-y-2.5 min-w-0">
                {diffRows.map((row) => {
                  const pct = row.total > 0 ? Math.round((row.solved / row.total) * 100) : 0;
                  return (
                    <div key={row.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className={`font-medium ${row.textColor}`}>{row.label}</span>
                        <span className="text-slate-400 font-mono text-[11px] ml-auto">{row.pts}</span>
                        <span className="text-white font-semibold tabular-nums">
                          {row.solved}
                          <span className="text-slate-500 font-normal">/{row.total}</span>
                        </span>
                      </div>
                      <div className={`h-1.5 rounded-full overflow-hidden ${row.trackBg}`}>
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${row.barBg}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Points & Streak Card */}
            <div className="rounded-xl border border-obsidian-700/80 bg-obsidian-900/70 p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                    Total Points
                  </div>
                  <div className="text-3xl font-bold text-white tabular-nums tracking-tight mt-0.5">
                    {stats.total_points}
                    <span className="text-sm font-medium text-amber-400 ml-1.5">pts</span>
                  </div>
                </div>
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                  <Award className="w-4.5 h-4.5 text-amber-300" />
                </div>
              </div>

              <div className="text-[11px] text-slate-400 font-mono">
                Solved: <span className="text-slate-200">{stats.solved_points}</span> · Active days:{' '}
                <span className="text-slate-200">{stats.activity_points}</span>{' '}
                <span className="text-slate-500">(+5/day)</span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-obsidian-800">
                <div className="rounded-lg bg-obsidian-850/90 border border-obsidian-750 px-2.5 py-2">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Flame className="w-3 h-3 text-amber-400" />
                    Streak
                  </div>
                  <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                    {stats.current_streak}d
                  </div>
                </div>
                <div className="rounded-lg bg-obsidian-850/90 border border-obsidian-750 px-2.5 py-2">
                  <div className="text-[10px] text-slate-400">Max Streak</div>
                  <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                    {stats.max_streak}d
                  </div>
                </div>
                <div className="rounded-lg bg-obsidian-850/90 border border-obsidian-750 px-2.5 py-2">
                  <div className="text-[10px] text-slate-400">Acceptance</div>
                  <div className="text-sm font-bold text-emerald-400 tabular-nums mt-0.5">
                    {acceptanceRate}%
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 52-Week Daily Submission Heatmap (LeetCode Style) */}
          <div className="rounded-xl border border-obsidian-700/80 bg-obsidian-900/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-400" />
                <span className="text-sm text-slate-200">
                  <strong className="text-white tabular-nums">{stats.submissions_past_year}</strong>{' '}
                  submission{stats.submissions_past_year === 1 ? '' : 's'} in the past one year
                </span>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <span>
                  Total active days:{' '}
                  <strong className="text-slate-200 tabular-nums">{stats.total_active_days}</strong>
                </span>
                <span>
                  Max streak:{' '}
                  <strong className="text-slate-200 tabular-nums">{stats.max_streak}</strong>
                </span>
              </div>
            </div>

            {/* Scrollable month-grouped calendar grid */}
            <div className="relative overflow-x-auto pb-1">
              <div className="flex items-end gap-[9px] min-w-max pr-1">
                {monthBlocks.map((block) => (
                  <div key={block.key} className="flex flex-col gap-1.5">
                    <div className="flex gap-[3px]">
                      {block.weeks.map((week, wIdx) => (
                        <div key={wIdx} className="flex flex-col gap-[3px]">
                          {week.map((cell, dIdx) => {
                            if (!cell.dateKey) {
                              return <div key={dIdx} className="w-[10px] h-[10px]" />;
                            }
                            const bg = cell.inRange ? getIntensityColor(cell.count) : '#1a1c21';
                            return (
                              <button
                                key={cell.dateKey}
                                type="button"
                                aria-label={`${cell.count} submissions on ${formatReadableDate(cell.date)}`}
                                onMouseEnter={() => setHovered(cell)}
                                onMouseLeave={() => setHovered(null)}
                                style={{ backgroundColor: bg }}
                                className={`w-[10px] h-[10px] rounded-[2px] transition-transform hover:scale-125 focus:outline-none ${
                                  cell.inRange ? 'cursor-pointer' : 'opacity-40 cursor-default'
                                }`}
                              />
                            );
                          })}
                        </div>
                      ))}
                    </div>
                    <div className="text-[10px] text-slate-500 text-center font-medium select-none">
                      {block.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Hover Tooltip & Legend */}
            <div className="mt-3 pt-2.5 border-t border-obsidian-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="text-slate-400 min-h-[16px]">
                {hovered ? (
                  <span>
                    <strong className="text-white">
                      {hovered.count} submission{hovered.count === 1 ? '' : 's'}
                    </strong>{' '}
                    on <span className="text-slate-200">{formatReadableDate(hovered.date)}</span>
                    {hovered.accepted > 0 && (
                      <span className="text-emerald-400">
                        {' '}
                        · {hovered.accepted} accepted
                      </span>
                    )}
                    {hovered.count > 0 && (
                      <span className="text-amber-300"> · +5 active day pts</span>
                    )}
                  </span>
                ) : (
                  <span>Hover any day to inspect daily submission activity.</span>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[10px] text-slate-500 select-none">
                <span>Less</span>
                {[0, 1, 2, 4, 6].map((lvl) => (
                  <span
                    key={lvl}
                    style={{ backgroundColor: getIntensityColor(lvl) }}
                    className="w-[10px] h-[10px] rounded-[2px] inline-block"
                  />
                ))}
                <span>More</span>
              </div>
            </div>
          </div>

          {!user && (
            <div className="rounded-xl border border-obsidian-700/70 bg-obsidian-800/40 px-4 py-3 flex items-center justify-between gap-3">
              <div className="text-xs text-slate-300">
                Sign in to save your points, streaks, and daily submission graph across all devices.
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="shrink-0 h-8 px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-xs font-medium inline-flex items-center gap-1.5 transition"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
