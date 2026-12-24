import {
  ChevronDown,
  Loader2,
  Play,
  RotateCcw,
  Send,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { HealthResponse, LANGUAGES, Language, Problem } from '../types';
import { getDifficultyBadge } from './verdictStyle';

interface HeaderProps {
  problems: Problem[];
  activeProblem: Problem | null;
  onSelectProblem: (problemId: string) => void;
  language: Language;
  onSelectLanguage: (lang: Language) => void;
  health: HealthResponse | null;
  healthError: boolean;
  isBusy: boolean;
  activeMode: 'run' | 'submit' | 'custom' | null;
  onRun: () => void;
  onSubmit: () => void;
  onReset: () => void;
}

export function Header({
  problems,
  activeProblem,
  onSelectProblem,
  language,
  onSelectLanguage,
  health,
  healthError,
  isBusy,
  activeMode,
  onRun,
  onSubmit,
  onReset,
}: HeaderProps) {
  const isHealthy = health?.status === 'ok' && !healthError;

  return (
    <header className="h-14 shrink-0 border-b border-obsidian-700/80 bg-obsidian-900/95 px-4 flex items-center justify-between gap-3 select-none">
      {/* Left: Brand + Problem Selector */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2.5 pr-3 border-r border-obsidian-700/80">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 border border-cyan-500/30 flex items-center justify-center">
            <Shield className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="leading-none">
            <div className="text-sm font-semibold tracking-tight text-white flex items-center gap-1.5">
              AegisRun
              <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-obsidian-800 text-cyan-300 border border-obsidian-700">
                RCE
              </span>
            </div>
            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
              Isolated Container Judge
            </div>
          </div>
        </div>

        {/* Problem Switcher */}
        <div className="relative flex items-center min-w-0">
          <select
            aria-label="Select problem"
            value={activeProblem?.id ?? ''}
            onChange={(e) => onSelectProblem(e.target.value)}
            className="appearance-none bg-obsidian-850 hover:bg-obsidian-800 border border-obsidian-700 rounded-md pl-3 pr-8 py-1.5 text-xs font-medium text-slate-100 focus:outline-none focus:border-cyan-500/60 transition cursor-pointer max-w-[220px] truncate"
          >
            {problems.map((p) => (
              <option key={p.id} value={p.id} className="bg-obsidian-900">
                {p.title}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5" />
        </div>

        {activeProblem && (
          <span
            className={`hidden sm:inline-flex items-center text-[11px] font-medium px-2 py-0.5 rounded-full border ${getDifficultyBadge(
              activeProblem.difficulty,
            )}`}
          >
            {activeProblem.difficulty}
          </span>
        )}
      </div>

      {/* Center: Sandbox Security & Health Telemetry */}
      <div className="hidden lg:flex items-center gap-2">
        <div
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-obsidian-850 border border-obsidian-700/80 text-[11px] font-mono text-slate-400"
          title="Every container enforces NetworkDisabled, 128 MB hard RAM (no swap), 0.5 vCPU, and 50 PIDs limit"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>128MB</span>
          <span className="text-obsidian-700">·</span>
          <span>0.5 vCPU</span>
          <span className="text-obsidian-700">·</span>
          <span>no-net</span>
          <span className="text-obsidian-700">·</span>
          <span>50 PIDs</span>
        </div>

        <div
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-obsidian-850 border border-obsidian-700/80 text-[11px] font-mono"
          title={
            isHealthy
              ? `API & Redis online · Queue depth: ${health?.queue_depth ?? 0}`
              : 'API or Redis unreachable — ensure cmd/api and docker compose Redis are running'
          }
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isHealthy ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]' : 'bg-rose-500 animate-pulse'
            }`}
          />
          <span className={isHealthy ? 'text-slate-300' : 'text-rose-300'}>
            {isHealthy ? `Redis OK (${health?.queue_depth ?? 0})` : 'Offline'}
          </span>
        </div>
      </div>

      {/* Right: Language + Actions */}
      <div className="flex items-center gap-2">
        <div className="relative flex items-center">
          <select
            aria-label="Select language"
            value={language}
            onChange={(e) => onSelectLanguage(e.target.value as Language)}
            className="appearance-none bg-obsidian-850 hover:bg-obsidian-800 border border-obsidian-700 rounded-md pl-2.5 pr-7 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500/60 transition cursor-pointer"
          >
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id} className="bg-obsidian-900">
                {l.label} {l.version}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2" />
        </div>

        <button
          type="button"
          onClick={onReset}
          disabled={isBusy}
          title="Reset to starter code"
          className="p-1.5 rounded-md border border-obsidian-700 bg-obsidian-850 text-slate-400 hover:text-slate-100 hover:bg-obsidian-800 disabled:opacity-40 transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onRun}
          disabled={isBusy || !activeProblem}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-obsidian-800 hover:bg-obsidian-700 text-slate-100 border border-obsidian-700 hover:border-slate-500/60 disabled:opacity-50 disabled:cursor-not-allowed transition"
          title="Run code (Ctrl+Enter)"
        >
          {isBusy && (activeMode === 'run' || activeMode === 'custom') ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
          ) : (
            <Play className="w-3.5 h-3.5 text-cyan-400 fill-cyan-400/20" />
          )}
          Run
        </button>

        <button
          type="button"
          onClick={onSubmit}
          disabled={isBusy || !activeProblem}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm shadow-emerald-950/50 disabled:opacity-50 disabled:cursor-not-allowed transition"
          title="Submit against all hidden test cases (Ctrl+Shift+Enter)"
        >
          {isBusy && activeMode === 'submit' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          Submit
        </button>
      </div>
    </header>
  );
}

