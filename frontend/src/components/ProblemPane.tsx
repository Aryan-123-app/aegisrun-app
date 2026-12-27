import { ReactNode, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  GitCompare,
  HelpCircle,
  History,
  Lightbulb,
  Maximize2,
  Minimize2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  Tag,
  Terminal,
  Trash2,
} from 'lucide-react';
import { formatMB, formatTime } from '../api';
import { PROBLEM_EXTRAS } from '../data/presets';
import { REFERENCE_SOLUTIONS } from '../data/solutions';
import { HistoryEntry, LANGUAGES, Language, Problem, Verdict } from '../types';
import { getDifficultyBadge, getVerdictMeta } from './verdictStyle';

interface ProblemPaneProps {
  problem: Problem | null;
  loading: boolean;
  error: string | null;
  history: HistoryEntry[];
  isSolved: boolean;
  isStarred: boolean;
  solvedCount: number;
  totalProblems: number;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onToggleStar: () => void;
  onUseExampleInput: (input: string) => void;
  onCopyText: (label: string, text: string) => void;
  onInspectHistory: (entry: HistoryEntry) => void;
  onRestoreCode: (entry: HistoryEntry) => void;
  onLoadSolution: (lang: Language, code: string) => void;
  onCompareHistory: (entry: HistoryEntry) => void;
  onClearHistory: () => void;
  onOpenShortcuts: () => void;
}

function renderInlineCode(text: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1.5 py-[1px] mx-0.5 rounded bg-obsidian-750/90 border border-obsidian-700 font-mono text-[12px] text-slate-100"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function renderDescription(desc: string): ReactNode {
  const blocks = desc.split('\n\n');
  return blocks.map((block, idx) => {
    const lines = block.split('\n');
    const allBullets = lines.every((l) => l.trim().startsWith('- '));
    if (allBullets) {
      return (
        <ul key={idx} className="space-y-2 pl-4 list-disc marker:text-slate-500 text-slate-200/95">
          {lines.map((l, li) => (
            <li key={li} className="leading-relaxed">
              {renderInlineCode(l.trim().slice(2))}
            </li>
          ))}
        </ul>
      );
    }
    return (
      <p key={idx} className="text-slate-200/95 leading-[1.7] whitespace-pre-line">
        {lines.map((l, li) => (
          <span key={li}>
            {li > 0 && <br />}
            {l.trim().startsWith('- ') ? (
              <span className="inline-block pl-2">• {renderInlineCode(l.trim().slice(2))}</span>
            ) : (
              renderInlineCode(l)
            )}
          </span>
        ))}
      </p>
    );
  });
}

export function ProblemPane({
  problem,
  loading,
  error,
  history,
  isSolved,
  isStarred,
  solvedCount,
  totalProblems,
  isMaximized,
  onToggleMaximize,
  onToggleStar,
  onUseExampleInput,
  onCopyText,
  onInspectHistory,
  onRestoreCode,
  onLoadSolution,
  onCompareHistory,
  onClearHistory,
  onOpenShortcuts,
}: ProblemPaneProps) {
  const [tab, setTab] = useState<'description' | 'editorial' | 'submissions'>('description');
  const [showHint, setShowHint] = useState(false);
  const [showTopics, setShowTopics] = useState(false);
  const [verdictFilter, setVerdictFilter] = useState<'ALL' | Verdict>('ALL');
  const [solutionLang, setSolutionLang] = useState<Language>('python');
  const [solutionRevealed, setSolutionRevealed] = useState(false);

  useEffect(() => {
    setSolutionRevealed(false);
    setShowHint(false);
  }, [problem?.id]);

  const extra = problem ? PROBLEM_EXTRAS[problem.id] : undefined;
  const problemHistory = problem
    ? history.filter((h) => h.problem_id === problem.id)
    : history;
  const filteredHistory =
    verdictFilter === 'ALL'
      ? problemHistory
      : problemHistory.filter((h) => h.result.verdict === verdictFilter);

  return (
    <section className="ide-pane h-full flex flex-col min-w-0">
      {/* LeetCode-style Tab Strip */}
      <div className="h-10 shrink-0 px-2 border-b border-obsidian-700/75 bg-obsidian-800/80 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-0.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('description')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium transition shrink-0 ${
              tab === 'description'
                ? 'bg-obsidian-700/80 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-obsidian-750/60'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
            Description
          </button>
          <button
            type="button"
            onClick={() => setTab('editorial')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium transition shrink-0 ${
              tab === 'editorial'
                ? 'bg-obsidian-700/80 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-obsidian-750/60'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Editorial
          </button>
          <button
            type="button"
            onClick={() => setTab('submissions')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium transition shrink-0 ${
              tab === 'submissions'
                ? 'bg-obsidian-700/80 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-obsidian-750/60'
            }`}
          >
            <History className="w-3.5 h-3.5 text-sky-400" />
            Submissions
            {problemHistory.length > 0 && (
              <span className="text-[10px] font-mono px-1.5 rounded-full bg-obsidian-900 text-slate-300 border border-obsidian-700">
                {problemHistory.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleMaximize}
          title={isMaximized ? 'Restore Split' : 'Expand Problem Pane'}
          className="w-7 h-7 shrink-0 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-obsidian-750 transition"
        >
          {isMaximized ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-5 py-5 text-[13.5px]">
        {loading && (
          <div className="space-y-4 animate-pulse">
            <div className="h-7 w-2/3 bg-obsidian-800 rounded-md" />
            <div className="flex gap-2">
              <div className="h-5 w-14 bg-obsidian-800 rounded-full" />
              <div className="h-5 w-20 bg-obsidian-800 rounded-full" />
            </div>
            <div className="space-y-2 pt-2">
              <div className="h-4 w-full bg-obsidian-800/70 rounded" />
              <div className="h-4 w-5/6 bg-obsidian-800/70 rounded" />
              <div className="h-4 w-3/4 bg-obsidian-800/70 rounded" />
            </div>
            <div className="h-28 w-full bg-obsidian-800/60 rounded-lg mt-4" />
          </div>
        )}

        {!loading && error && (
          <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs space-y-1.5">
            <div className="font-semibold text-sm">Unable to reach AegisRun API</div>
            <div className="text-rose-300/90 font-mono">{error}</div>
            <div className="text-slate-400 pt-1">
              Start Redis (<code className="text-slate-200">docker compose up -d</code>) and{' '}
              <code className="text-slate-200">cmd/api</code>, then refresh this tab.
            </div>
          </div>
        )}

        {/* DESCRIPTION TAB */}
        {!loading && !error && tab === 'description' && problem && (
          <div className="space-y-5 animate-fade-up">
            {/* Title + Solved Badge */}
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-[20px] font-semibold text-white tracking-tight leading-snug">
                {extra ? `${extra.number}. ` : ''}
                {problem.title}
              </h1>
              {isSolved && (
                <span className="shrink-0 inline-flex items-center gap-1 text-xs font-medium text-emerald-400 mt-1">
                  Solved
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </span>
              )}
            </div>

            {/* Metadata Chips Row (LeetCode style) */}
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`inline-flex items-center text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${getDifficultyBadge(
                  problem.difficulty,
                )}`}
              >
                {problem.difficulty}
              </span>
              {extra && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowTopics((v) => !v)}
                    className={`inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full border transition ${
                      showTopics
                        ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                        : 'bg-obsidian-800 text-slate-300 border-obsidian-700 hover:bg-obsidian-750'
                    }`}
                  >
                    <Tag className="w-3 h-3" />
                    Topics
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHint((v) => !v)}
                    className={`inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full border transition ${
                      showHint
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : 'bg-obsidian-800 text-slate-300 border-obsidian-700 hover:bg-obsidian-750'
                    }`}
                  >
                    <Lightbulb className="w-3 h-3" />
                    Hint
                  </button>
                </>
              )}
              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-obsidian-800/80 border border-obsidian-700 text-slate-400">
                <ShieldCheck className="w-3 h-3 text-emerald-400" />
                3s · 128MB
              </span>
            </div>

            {showTopics && extra && (
              <div className="flex items-center gap-1.5 flex-wrap animate-fade-up">
                {extra.topics.map((topic) => (
                  <span
                    key={topic}
                    className="text-[11px] px-2.5 py-1 rounded-md bg-obsidian-900 border border-obsidian-700 text-cyan-200 font-medium"
                  >
                    {topic}
                  </span>
                ))}
              </div>
            )}

            {showHint && extra && (
              <div className="p-3.5 rounded-lg border border-amber-500/30 bg-amber-500/8 text-xs text-amber-100/90 leading-relaxed animate-fade-up">
                <span className="font-semibold text-amber-300 mr-1.5">Hint:</span>
                {extra.hint}
              </div>
            )}

            {/* Statement */}
            <div className="space-y-3.5">{renderDescription(problem.description)}</div>

            {/* LeetCode Vertical-Bar Examples */}
            {problem.examples && problem.examples.length > 0 && (
              <div className="space-y-5 pt-2">
                {problem.examples.map((ex, i) => (
                  <div key={i} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[13px] font-semibold text-white">
                        Example {i + 1}:
                      </h2>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onCopyText(`Example ${i + 1} input`, ex.input)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-slate-400 hover:text-slate-200 hover:bg-obsidian-800 transition"
                        >
                          <Copy className="w-3 h-3" />
                          Copy
                        </button>
                        <button
                          type="button"
                          onClick={() => onUseExampleInput(ex.input)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-cyan-400 hover:text-cyan-300 hover:bg-cyan-500/10 transition"
                        >
                          <Terminal className="w-3 h-3" />
                          Use as Testcase
                        </button>
                      </div>
                    </div>

                    <div className="pl-4 border-l-2 border-obsidian-600/80 space-y-1.5 font-mono text-[12.5px]">
                      <div className="flex items-start gap-2">
                        <span className="font-semibold text-slate-200 shrink-0">Input:</span>
                        <pre className="text-slate-300 whitespace-pre-wrap break-all">{ex.input}</pre>
                      </div>
                      <div className="flex items-start gap-2">
                        <span className="font-semibold text-slate-200 shrink-0">Output:</span>
                        <pre className="text-emerald-300 whitespace-pre-wrap break-all">{ex.output}</pre>
                      </div>
                      {ex.explanation && (
                        <div className="pt-1 font-sans text-[12.5px] text-slate-400">
                          <span className="font-semibold text-slate-200 mr-1">Explanation:</span>
                          {renderInlineCode(ex.explanation)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Constraints */}
            {problem.constraints && problem.constraints.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h2 className="text-[13px] font-semibold text-white">Constraints:</h2>
                <ul className="space-y-1.5 pl-4 list-disc marker:text-slate-500">
                  {problem.constraints.map((c, i) => (
                    <li key={i} className="text-[12.5px] text-slate-300">
                      <code className="px-1.5 py-0.5 rounded bg-obsidian-900 border border-obsidian-700/80 font-mono text-[12px] text-slate-200">
                        {c}
                      </code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* EDITORIAL TAB */}
        {!loading && !error && tab === 'editorial' && problem && (
          <div className="space-y-5 animate-fade-up">
            <div>
              <h2 className="text-base font-semibold text-white">Approach & Complexity</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Reference strategy for {problem.title}
              </p>
            </div>

            {extra ? (
              <>
                <div className="p-4 rounded-xl border border-obsidian-700 bg-obsidian-900/90 text-[13px] leading-relaxed text-slate-200">
                  {extra.approach}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl border border-obsidian-700 bg-obsidian-900">
                    <div className="text-[10.5px] uppercase tracking-wider text-slate-500 font-semibold">
                      Time Complexity
                    </div>
                    <div className="text-lg font-mono font-semibold text-cyan-300 mt-1">
                      {extra.timeComplexity}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-obsidian-700 bg-obsidian-900">
                    <div className="text-[10.5px] uppercase tracking-wider text-slate-500 font-semibold">
                      Space Complexity
                    </div>
                    <div className="text-lg font-mono font-semibold text-emerald-300 mt-1">
                      {extra.spaceComplexity}
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-obsidian-700/80 bg-obsidian-850 space-y-2">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    AegisRun Sandbox Limits
                  </div>
                  <div className="grid grid-cols-2 gap-y-1.5 gap-x-4 text-xs font-mono text-slate-300">
                    <span className="text-slate-500">Memory Cap</span>
                    <span>128 MB (no swap)</span>
                    <span className="text-slate-500">CPU Quota</span>
                    <span>0.5 vCPU</span>
                    <span className="text-slate-500">PIDs Limit</span>
                    <span>50 processes</span>
                    <span className="text-slate-500">Network</span>
                    <span>Disabled</span>
                    <span className="text-slate-500">Compile / Exec</span>
                    <span>5s / 3s hard timeout</span>
                  </div>
                </div>

                {/* Complete Reference Solutions (kept out of the editor!) */}
                {REFERENCE_SOLUTIONS[problem.id] && (
                  <div className="rounded-xl border border-obsidian-700 bg-obsidian-900 overflow-hidden">
                    <div className="px-3 py-2 border-b border-obsidian-700/80 bg-obsidian-800/70 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1">
                        {LANGUAGES.map((l) => (
                          <button
                            key={l.id}
                            type="button"
                            onClick={() => setSolutionLang(l.id)}
                            className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                              solutionLang === l.id
                                ? 'bg-obsidian-700 text-white'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {l.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSolutionRevealed((v) => !v)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-obsidian-750 hover:bg-obsidian-700 text-slate-200 border border-obsidian-700 transition"
                        >
                          {solutionRevealed ? (
                            <>
                              <EyeOff className="w-3 h-3" />
                              Hide
                            </>
                          ) : (
                            <>
                              <Eye className="w-3 h-3 text-cyan-400" />
                              Reveal
                            </>
                          )}
                        </button>
                        {solutionRevealed && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onCopyText(
                                  `${solutionLang} solution`,
                                  REFERENCE_SOLUTIONS[problem.id][solutionLang],
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-300 hover:text-white hover:bg-obsidian-750 transition"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onLoadSolution(
                                  solutionLang,
                                  REFERENCE_SOLUTIONS[problem.id][solutionLang],
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 transition"
                            >
                              <ArrowUpRight className="w-3 h-3" />
                              Load
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="relative p-3.5 overflow-x-auto">
                      <pre
                        className={`font-mono text-[12px] leading-relaxed text-slate-200 whitespace-pre transition duration-200 ${
                          solutionRevealed ? '' : 'blur-[3px] opacity-45 select-none'
                        }`}
                      >
                        {REFERENCE_SOLUTIONS[problem.id][solutionLang]}
                      </pre>
                      {!solutionRevealed && (
                        <div className="absolute inset-0 flex items-center justify-center">
                          <button
                            type="button"
                            onClick={() => setSolutionRevealed(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-obsidian-800/95 hover:bg-obsidian-750 border border-cyan-500/40 text-xs font-medium text-cyan-200 shadow-lg transition"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Reveal {LANGUAGES.find((l) => l.id === solutionLang)?.label} Solution
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-xs text-slate-400">No editorial notes available yet.</div>
            )}
          </div>
        )}

        {/* SUBMISSIONS TAB */}
        {!loading && !error && tab === 'submissions' && (
          <div className="space-y-3 animate-fade-up">
            {/* Verdict Filters + Clear All */}
            {problemHistory.length > 0 && (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(['ALL', 'Accepted', 'Wrong Answer', 'Time Limit Exceeded', 'Compilation Error'] as const).map(
                    (f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setVerdictFilter(f)}
                        className={`px-2 py-1 rounded-md text-[10.5px] font-medium border transition ${
                          verdictFilter === f
                            ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                            : 'bg-obsidian-850 text-slate-400 border-obsidian-700 hover:text-slate-200'
                        }`}
                      >
                        {f === 'ALL' ? `All (${problemHistory.length})` : f}
                      </button>
                    ),
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClearHistory}
                  title="Clear all saved submissions"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 border border-obsidian-700 hover:border-rose-500/30 transition"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              </div>
            )}

            {filteredHistory.length === 0 ? (
              <div className="py-16 text-center text-slate-500 text-xs space-y-2">
                <History className="w-7 h-7 mx-auto text-obsidian-600" />
                <div>
                  {problemHistory.length === 0
                    ? 'No submissions yet — only Submit clicks are saved here.'
                    : 'No submissions match the selected filter.'}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredHistory.map((entry) => {
                  const meta = getVerdictMeta(entry.result.verdict);
                  return (
                    <div
                      key={entry.job_id}
                      onClick={() => onInspectHistory(entry)}
                      className="p-3 rounded-xl border border-obsidian-700/80 bg-obsidian-900/90 hover:border-obsidian-600 hover:bg-obsidian-850 transition cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${meta.badge}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                          {entry.result.verdict}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          {formatTime(entry.created_at)}
                        </span>
                      </div>

                      <div className="mt-2.5 flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono text-slate-400">
                        <span className="px-1.5 py-0.5 rounded bg-obsidian-800 border border-obsidian-700 text-slate-200 uppercase text-[10px]">
                          {entry.language}
                        </span>
                        <span className="capitalize text-slate-500">{entry.mode}</span>
                        {entry.result.total_count > 0 && (
                          <span className="text-slate-300">
                            {entry.result.passed_count}/{entry.result.total_count}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-500" />
                          {entry.result.max_duration_ms}ms
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Cpu className="w-3 h-3 text-slate-500" />
                          {formatMB(entry.result.peak_memory_bytes)}
                        </span>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-obsidian-700/60 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRestoreCode(entry);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-obsidian-800 hover:bg-obsidian-750 border border-obsidian-700 text-slate-200 transition"
                        >
                          <RotateCcw className="w-3 h-3 text-cyan-400" />
                          Restore Code
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCompareHistory(entry);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-obsidian-800 hover:bg-obsidian-750 border border-obsidian-700 text-slate-200 transition"
                        >
                          <GitCompare className="w-3 h-3 text-amber-400" />
                          Compare Diff
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom LeetCode Micro-Toolbar */}
      <div className="h-9 shrink-0 px-3 border-t border-obsidian-700/75 bg-obsidian-850/90 flex items-center justify-between text-[11px] text-slate-400 select-none">
        <div className="flex items-center gap-3 font-mono">
          <span className="text-slate-400">
            <span className="text-emerald-400 font-semibold">{solvedCount}</span>/{totalProblems} Solved
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleStar}
            title={isStarred ? 'Remove bookmark' : 'Bookmark problem'}
            className={`w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-obsidian-750 transition ${
              isStarred ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${isStarred ? 'fill-amber-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() =>
              problem && onCopyText('Problem title', `${extra ? `${extra.number}. ` : ''}${problem.title}`)
            }
            title="Copy problem title"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-200 hover:bg-obsidian-750 transition"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenShortcuts}
            title="Keyboard shortcuts"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-200 hover:bg-obsidian-750 transition"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
