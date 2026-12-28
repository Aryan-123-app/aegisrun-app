import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Command,
  Flame,
  List,
  Loader2,
  LogIn,
  LogOut,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Shield,
  Shuffle,
  Snowflake,
  Timer,
  Trophy,
} from 'lucide-react';
import { Problem, SubmissionMode, User } from '../types';

interface HeaderProps {
  problems: Problem[];
  activeProblem: Problem | null;
  solvedCount: number;
  points: number;
  streak: number;
  isBusy: boolean;
  activeMode: SubmissionMode | null;
  elapsedMs: number;
  isFullscreen: boolean;
  snowfallEnabled: boolean;
  user: User | null;
  onOpenAuth: () => void;
  onOpenActivity: () => void;
  onLogout: () => void;
  onOpenProblemDrawer: () => void;
  onPrevProblem: () => void;
  onNextProblem: () => void;
  onShuffleProblem: () => void;
  onRun: () => void;
  onSubmit: () => void;
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
  onToggleFullscreen: () => void;
  onToggleSnowfall: () => void;
}

function formatStopwatch(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function Header({
  problems,
  activeProblem,
  solvedCount,
  points,
  streak,
  isBusy,
  activeMode,
  elapsedMs,
  isFullscreen,
  snowfallEnabled,
  user,
  onOpenAuth,
  onOpenActivity,
  onLogout,
  onOpenProblemDrawer,
  onPrevProblem,
  onNextProblem,
  onShuffleProblem,
  onRun,
  onSubmit,
  onOpenCommandPalette,
  onOpenSettings,
  onToggleFullscreen,
  onToggleSnowfall,
}: HeaderProps) {
  const [timerOpen, setTimerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const timerRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => setTimerSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (timerRef.current && !timerRef.current.contains(e.target as Node)) {
        setTimerOpen(false);
      }
      if (userRef.current && !userRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onClickOutside);
    return () => window.removeEventListener('mousedown', onClickOutside);
  }, []);

  const canNavigate = problems.length > 1;

  return (
    <header className="h-12 shrink-0 px-3 flex items-center justify-between gap-2 select-none relative z-30">
      {/* LEFT: Brand + Problem Navigation */}
      <div className="flex items-center gap-1 min-w-0">
        <button
          type="button"
          onClick={onOpenProblemDrawer}
          className="flex items-center gap-2 pr-2.5 pl-1 py-1 rounded-lg hover:bg-obsidian-800/80 transition"
          title="Open Problem List"
        >
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500/25 via-emerald-500/20 to-amber-500/15 border border-cyan-400/35 flex items-center justify-center shadow-sm">
            <Shield className="w-3.5 h-3.5 text-cyan-300" />
          </div>
          <span className="hidden sm:inline text-[13.5px] font-semibold tracking-tight text-white">
            Aegis<span className="text-cyan-400">Run</span>
          </span>
        </button>

        <div className="h-4 w-px bg-obsidian-700 mx-1 hidden sm:block" />

        <div className="flex items-center bg-obsidian-875/70 border border-obsidian-700/60 rounded-lg p-0.5">
          <button
            type="button"
            onClick={onOpenProblemDrawer}
            className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium text-slate-200 hover:bg-obsidian-750 transition"
            title="Browse Problems"
          >
            <List className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden md:inline max-w-[140px] truncate">
              {activeProblem ? activeProblem.title : 'Problem List'}
            </span>
          </button>

          <button
            type="button"
            onClick={onPrevProblem}
            disabled={!canNavigate}
            title="Previous Problem"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-obsidian-750 disabled:opacity-35 transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onNextProblem}
            disabled={!canNavigate}
            title="Next Problem"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-obsidian-750 disabled:opacity-35 transition"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onShuffleProblem}
            disabled={!canNavigate}
            title="Pick Random Problem"
            className="w-7 h-7 hidden sm:inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-obsidian-750 disabled:opacity-35 transition"
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* CENTER: Clean Segmented Run / Submit Bar */}
      <div className="flex items-center gap-1.5">
        <div className="flex items-center bg-obsidian-800/95 border border-obsidian-700/80 rounded-lg p-0.5 shadow-pill">
          <button
            type="button"
            onClick={onRun}
            disabled={isBusy || !activeProblem}
            title="Run sample / custom testcase (Ctrl+Enter)"
            className="h-8 px-3.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-slate-100 hover:bg-obsidian-750 disabled:opacity-45 disabled:cursor-not-allowed transition"
          >
            {isBusy && (activeMode === 'run' || activeMode === 'custom') ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
            ) : (
              <Play className="w-3.5 h-3.5 text-slate-200 fill-slate-200/80" />
            )}
            <span className="hidden sm:inline">
              {isBusy && (activeMode === 'run' || activeMode === 'custom')
                ? `${(elapsedMs / 1000).toFixed(1)}s`
                : 'Run'}
            </span>
          </button>

          <div className="w-px h-4 bg-obsidian-700 mx-0.5" />

          <button
            type="button"
            onClick={onSubmit}
            disabled={isBusy || !activeProblem}
            title="Submit solution (Ctrl+Shift+Enter)"
            className="h-8 px-3.5 inline-flex items-center gap-1.5 rounded-md text-xs font-semibold text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/15 disabled:opacity-45 disabled:cursor-not-allowed transition"
          >
            {isBusy && activeMode === 'submit' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
            ) : (
              <CloudUpload className="w-3.5 h-3.5" />
            )}
            <span>
              {isBusy && activeMode === 'submit'
                ? `Judging ${(elapsedMs / 1000).toFixed(1)}s`
                : 'Submit'}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Quick Search (Ctrl+K)"
          className="hidden md:inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-obsidian-875/80 border border-obsidian-700/70 text-[11px] font-mono text-slate-400 hover:text-slate-200 hover:bg-obsidian-800 transition"
        >
          <Command className="w-3 h-3" />
          <span>K</span>
        </button>
      </div>

      {/* RIGHT: Solved Streak, Timer, Snowfall, Settings, Fullscreen */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenActivity}
          className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-obsidian-875/80 hover:bg-obsidian-800 border border-obsidian-700/60 hover:border-amber-500/35 text-xs font-mono transition"
          title={`${points} pts · ${streak}d streak · ${solvedCount}/${problems.length} solved — click to view activity graph`}
        >
          <Flame className={`w-3.5 h-3.5 ${streak > 0 ? 'text-amber-400 fill-amber-400/25' : 'text-slate-500'}`} />
          <span className={streak > 0 ? 'text-amber-300' : 'text-slate-400'}>{streak}</span>
          <span className="w-px h-3 bg-obsidian-700" />
          <Trophy className="w-3 h-3 text-amber-400" />
          <span className="text-slate-100">{points}</span>
        </button>

        {/* Coding Stopwatch */}
        <div ref={timerRef} className="relative hidden sm:block">
          <button
            type="button"
            onClick={() => setTimerOpen((v) => !v)}
            title="Session Timer"
            className={`h-8 px-2 inline-flex items-center gap-1 rounded-lg border text-[11px] font-mono transition ${
              timerRunning
                ? 'bg-cyan-500/10 border-cyan-500/35 text-cyan-300'
                : 'bg-obsidian-875/80 border-obsidian-700/60 text-slate-400 hover:text-slate-200 hover:bg-obsidian-800'
            }`}
          >
            <Timer className="w-3.5 h-3.5" />
            {(timerRunning || timerSeconds > 0) && (
              <span>{formatStopwatch(timerSeconds)}</span>
            )}
          </button>

          {timerOpen && (
            <div className="absolute right-0 top-10 w-52 rounded-xl border border-obsidian-700 bg-obsidian-850 shadow-2xl p-3 animate-fade-up z-50">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Session Timer
              </div>
              <div className="text-2xl font-mono font-semibold text-white my-2 tracking-wider">
                {formatStopwatch(timerSeconds)}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTimerRunning((r) => !r)}
                  className="flex-1 h-7 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-xs font-medium inline-flex items-center justify-center gap-1 transition"
                >
                  {timerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  {timerRunning ? 'Pause' : 'Start'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    setTimerSeconds(0);
                  }}
                  title="Reset timer"
                  className="w-7 h-7 rounded-md bg-obsidian-750 hover:bg-obsidian-700 border border-obsidian-700 text-slate-300 inline-flex items-center justify-center transition"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Snowfall Toggle */}
        <button
          type="button"
          onClick={onToggleSnowfall}
          title={snowfallEnabled ? 'Disable Snowfall' : 'Enable Snowfall'}
          className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition ${
            snowfallEnabled
              ? 'bg-sky-500/15 border-sky-400/35 text-sky-300'
              : 'bg-obsidian-875/80 border-obsidian-700/60 text-slate-400 hover:text-white hover:bg-obsidian-800'
          }`}
        >
          <Snowflake className="w-3.5 h-3.5" />
        </button>

        {/* Settings */}
        <button
          type="button"
          onClick={onOpenSettings}
          title="Editor Settings"
          className="w-8 h-8 inline-flex items-center justify-center rounded-lg bg-obsidian-875/80 border border-obsidian-700/60 text-slate-400 hover:text-white hover:bg-obsidian-800 transition"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        {/* True Fullscreen View Toggle */}
        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen Mode (Ctrl+Shift+F)'}
          className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition ${
            isFullscreen
              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
              : 'bg-obsidian-875/80 border-obsidian-700/60 text-slate-400 hover:text-white hover:bg-obsidian-800'
          }`}
        >
          {isFullscreen ? (
            <Minimize className="w-3.5 h-3.5" />
          ) : (
            <Maximize className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Auth / Profile Menu */}
        {user ? (
          <div ref={userRef} className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen((v) => !v)}
              title={user.email}
              className="h-8 pl-1 pr-2 inline-flex items-center gap-1.5 rounded-lg bg-obsidian-875/90 hover:bg-obsidian-800 border border-obsidian-700/80 transition"
            >
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.username}
                  className="w-6 h-6 rounded-md object-cover"
                />
              ) : (
                <span className="w-6 h-6 rounded-md bg-gradient-to-br from-cyan-500/40 to-emerald-500/40 text-[11px] font-semibold text-white inline-flex items-center justify-center uppercase">
                  {user.username.slice(0, 1)}
                </span>
              )}
              <span className="hidden md:inline text-xs font-medium text-slate-200 max-w-[90px] truncate">
                {user.username}
              </span>
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 top-10 w-52 rounded-xl border border-obsidian-700 bg-obsidian-850 shadow-2xl p-2 animate-fade-up z-50">
                <div className="px-2.5 py-2 border-b border-obsidian-700/70 mb-1.5">
                  <div className="text-xs font-semibold text-white truncate">{user.username}</div>
                  <div className="text-[11px] text-slate-400 truncate">{user.email}</div>
                  <div className="text-[10px] font-mono text-emerald-400 mt-1">
                    Synced across devices
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onOpenActivity();
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-obsidian-750 inline-flex items-center gap-2 transition mb-0.5"
                >
                  <Trophy className="w-3.5 h-3.5 text-amber-400" />
                  Activity &amp; Points
                  <span className="ml-auto text-[10px] font-mono text-amber-300">{points}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onLogout();
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-2 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-obsidian-875/90 hover:bg-obsidian-800 border border-obsidian-700/80 text-xs font-medium text-slate-200 transition"
          >
            <LogIn className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
}
