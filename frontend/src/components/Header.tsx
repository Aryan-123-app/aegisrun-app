import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Command,
  Flame,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Shield,
  ShieldAlert,
  Shuffle,
  Snowflake,
  Timer,
} from 'lucide-react';
import { ATTACK_PRESETS, AttackPreset } from '../data/presets';
import { HealthResponse, Problem, SubmissionMode } from '../types';

interface HeaderProps {
  problems: Problem[];
  activeProblem: Problem | null;
  solvedCount: number;
  health: HealthResponse | null;
  healthError: boolean;
  isBusy: boolean;
  activeMode: SubmissionMode | null;
  elapsedMs: number;
  isFocusMode: boolean;
  snowfallEnabled: boolean;
  onOpenProblemDrawer: () => void;
  onPrevProblem: () => void;
  onNextProblem: () => void;
  onShuffleProblem: () => void;
  onRun: () => void;
  onSubmit: () => void;
  onRunAttackPreset: (preset: AttackPreset) => void;
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
  onToggleFocusMode: () => void;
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
  health,
  healthError,
  isBusy,
  activeMode,
  elapsedMs,
  isFocusMode,
  snowfallEnabled,
  onOpenProblemDrawer,
  onPrevProblem,
  onNextProblem,
  onShuffleProblem,
  onRun,
  onSubmit,
  onRunAttackPreset,
  onOpenCommandPalette,
  onOpenSettings,
  onToggleFocusMode,
  onToggleSnowfall,
}: HeaderProps) {
  const isHealthy = health?.status === 'ok' && !healthError;
  const [attackOpen, setAttackOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const attackRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => setTimerSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (attackRef.current && !attackRef.current.contains(e.target as Node)) {
        setAttackOpen(false);
      }
      if (timerRef.current && !timerRef.current.contains(e.target as Node)) {
        setTimerOpen(false);
      }
    };
    window.addEventListener('mousedown', onClickOutside);
    return () => window.removeEventListener('mousedown', onClickOutside);
  }, []);

  const canNavigate = problems.length > 1;

  return (
    <header className="h-12 shrink-0 px-3 flex items-center justify-between gap-2 select-none relative z-30">
      {/* LEFT: Brand + Problem List Navigation */}
      <div className="flex items-center gap-1 min-w-0">
        <button
          type="button"
          onClick={onOpenProblemDrawer}
          className="flex items-center gap-2 pr-2.5 pl-1 py-1 rounded-lg hover:bg-obsidian-800/80 transition group"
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
            <span className="hidden md:inline max-w-[130px] truncate">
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

      {/* CENTER: Segmented LeetCode Action Cluster */}
      <div className="flex items-center gap-1.5">
        <div className="flex items-center bg-obsidian-800/95 border border-obsidian-700/80 rounded-lg p-0.5 shadow-pill">
          {/* Attack Lab Quick Trigger */}
          <div ref={attackRef} className="relative">
            <button
              type="button"
              onClick={() => setAttackOpen((v) => !v)}
              title="Attack Lab — test sandbox defenses live"
              className={`h-8 px-2.5 inline-flex items-center justify-center gap-1 rounded-md transition ${
                attackOpen
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-amber-400 hover:bg-obsidian-750'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
            </button>

            {attackOpen && (
              <div className="absolute left-0 top-10 w-80 rounded-xl border border-obsidian-700 bg-obsidian-850 shadow-2xl p-2 animate-fade-up z-50">
                <div className="px-2.5 py-1.5 border-b border-obsidian-700/70 mb-1.5 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                      Sandbox Attack Lab
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      Load & run real exploits to verify isolation
                    </div>
                  </div>
                </div>
                <div className="space-y-1">
                  {ATTACK_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setAttackOpen(false);
                        onRunAttackPreset(preset);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-obsidian-750 transition group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-100 group-hover:text-white">
                          {preset.label}
                        </span>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            preset.severity === 'rose'
                              ? 'bg-rose-500/10 text-rose-300 border-rose-500/25'
                              : preset.severity === 'amber'
                                ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                                : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25'
                          }`}
                        >
                          {preset.defense}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                        {preset.description}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="w-px h-4 bg-obsidian-700 mx-0.5" />

          {/* Run Button */}
          <button
            type="button"
            onClick={onRun}
            disabled={isBusy || !activeProblem}
            title="Run sample / custom testcase (Ctrl+Enter)"
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-slate-100 hover:bg-obsidian-750 disabled:opacity-45 disabled:cursor-not-allowed transition"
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

          {/* Submit Button */}
          <button
            type="button"
            onClick={onSubmit}
            disabled={isBusy || !activeProblem}
            title="Submit against all hidden testcases (Ctrl+Shift+Enter)"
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

        {/* Quick Command Palette Trigger */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Command Palette (Ctrl+K)"
          className="hidden md:inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-obsidian-875/80 border border-obsidian-700/70 text-[11px] font-mono text-slate-400 hover:text-slate-200 hover:bg-obsidian-800 transition"
        >
          <Command className="w-3 h-3" />
          <span>K</span>
        </button>
      </div>

      {/* RIGHT: Health, Streak, Timer, Settings, Focus */}
      <div className="flex items-center gap-1.5">
        {/* Live API / Redis Status */}
        <div
          className="hidden xl:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-obsidian-875/80 border border-obsidian-700/60 text-[11px] font-mono"
          title={
            isHealthy
              ? `Redis connected · Queue depth: ${health?.queue_depth ?? 0}`
              : 'API or Redis unreachable'
          }
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              isHealthy
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                : 'bg-rose-500 animate-pulse'
            }`}
          />
          <span className={isHealthy ? 'text-slate-300' : 'text-rose-300'}>
            {isHealthy ? `Q:${health?.queue_depth ?? 0}` : 'Offline'}
          </span>
        </div>

        {/* Solved Streak Pill */}
        <div
          className="hidden sm:inline-flex items-center gap-1 h-8 px-2 rounded-lg bg-obsidian-875/80 border border-obsidian-700/60 text-xs font-mono text-amber-300"
          title={`Solved ${solvedCount} of ${problems.length} problems`}
        >
          <Flame className="w-3.5 h-3.5 text-amber-400 fill-amber-400/20" />
          <span>{solvedCount}</span>
        </div>

        {/* Coding Stopwatch */}
        <div ref={timerRef} className="relative hidden sm:block">
          <button
            type="button"
            onClick={() => setTimerOpen((v) => !v)}
            title="Coding Stopwatch"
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
          title={snowfallEnabled ? 'Disable Snowfall Effect' : 'Enable Snowfall Effect'}
          className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition ${
            snowfallEnabled
              ? 'bg-sky-500/15 border-sky-400/35 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.2)]'
              : 'bg-obsidian-875/80 border-obsidian-700/60 text-slate-400 hover:text-white hover:bg-obsidian-800'
          }`}
        >
          <Snowflake className="w-3.5 h-3.5" />
        </button>

        {/* Settings */}
        <button
          type="button"
          onClick={onOpenSettings}
          title="Editor & IDE Settings"
          className="w-8 h-8 inline-flex items-center justify-center rounded-lg bg-obsidian-875/80 border border-obsidian-700/60 text-slate-400 hover:text-white hover:bg-obsidian-800 transition"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        {/* Focus / Maximize Editor Toggle */}
        <button
          type="button"
          onClick={onToggleFocusMode}
          title={isFocusMode ? 'Exit Focus Mode' : 'Focus Editor Mode'}
          className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition ${
            isFocusMode
              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
              : 'bg-obsidian-875/80 border-obsidian-700/60 text-slate-400 hover:text-white hover:bg-obsidian-800'
          }`}
        >
          {isFocusMode ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
    </header>
  );
}
