import { ReactNode, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Clock,
  Cpu,
  History,
  Terminal,
} from 'lucide-react';
import { formatMB, formatTime } from '../api';
import { HistoryEntry, Problem } from '../types';
import { getDifficultyBadge, getVerdictMeta } from './verdictStyle';

interface ProblemPaneProps {
  problem: Problem | null;
  loading: boolean;
  error: string | null;
  history: HistoryEntry[];
  onUseExampleInput: (input: string) => void;
  onInspectHistory: (entry: HistoryEntry) => void;
}

function renderInlineCode(text: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-obsidian-800 border border-obsidian-700/80 font-mono text-[12px] text-cyan-200"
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
    const bulletLines = lines.filter((l) => l.trim().startsWith('- '));
    if (bulletLines.length === lines.length) {
      return (
        <ul key={idx} className="list-disc pl-5 space-y-1 text-slate-300">
          {lines.map((l, li) => (
            <li key={li}>{renderInlineCode(l.trim().slice(2))}</li>
          ))}
        </ul>
      );
    }
    return (
      <p key={idx} className="text-slate-300 leading-relaxed whitespace-pre-line">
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
  onUseExampleInput,
  onInspectHistory,
}: ProblemPaneProps) {
  const [tab, setTab] = useState<'description' | 'history'>('description');

  const problemHistory = problem
    ? history.filter((h) => h.problem_id === problem.id)
    : history;

  return (
    <section className="h-full flex flex-col bg-obsidian-900 border-r border-obsidian-700/80 min-w-0">
      {/* Pane Tabs */}
      <div className="h-10 shrink-0 px-2 border-b border-obsidian-700/80 bg-obsidian-900 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setTab('description')}
          className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-md text-xs font-medium transition ${
            tab === 'description'
              ? 'bg-obsidian-800 text-slate-100 border border-obsidian-700'
              : 'text-slate-400 hover:text-slate-200 hover:bg-obsidian-850 border border-transparent'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
          Description
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-md text-xs font-medium transition ${
            tab === 'history'
              ? 'bg-obsidian-800 text-slate-100 border border-obsidian-700'
              : 'text-slate-400 hover:text-slate-200 hover:bg-obsidian-850 border border-transparent'
          }`}
        >
          <History className="w-3.5 h-3.5 text-slate-400" />
          Submissions
          {problemHistory.length > 0 && (
            <span className="ml-0.5 text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-obsidian-700 text-slate-300">
              {problemHistory.length}
            </span>
          )}
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-5 text-[13.5px]">
        {loading && (
          <div className="space-y-3 animate-pulse">
            <div className="h-6 w-2/3 bg-obsidian-800 rounded" />
            <div className="h-4 w-full bg-obsidian-850 rounded" />
            <div className="h-4 w-5/6 bg-obsidian-850 rounded" />
            <div className="h-24 w-full bg-obsidian-850 rounded mt-6" />
          </div>
        )}

        {!loading && error && (
          <div className="p-4 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs space-y-1">
            <div className="font-semibold">Unable to load problems</div>
            <div className="text-rose-300/90 font-mono">{error}</div>
            <div className="text-slate-400 pt-1">
              Ensure Redis (<code className="text-slate-300">docker compose up -d</code>) and{' '}
              <code className="text-slate-300">cmd/api</code> are running on port 8080.
            </div>
          </div>
        )}

        {!loading && !error && tab === 'description' && problem && (
          <div className="space-y-6">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-lg font-semibold text-white tracking-tight">
                  {problem.title}
                </h1>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${getDifficultyBadge(
                    problem.difficulty,
                  )}`}
                >
                  {problem.difficulty}
                </span>
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500">
                id: {problem.id}
              </div>
            </div>

            <div className="space-y-3">{renderDescription(problem.description)}</div>

            {/* Examples */}
            {problem.examples && problem.examples.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Examples
                </h2>
                {problem.examples.map((ex, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-obsidian-700/80 bg-obsidian-850 overflow-hidden"
                  >
                    <div className="px-3.5 py-2 border-b border-obsidian-700/60 flex items-center justify-between bg-obsidian-800/40">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Example {i + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUseExampleInput(ex.input)}
                        className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300 transition"
                      >
                        <Terminal className="w-3 h-3" />
                        Use as input
                      </button>
                    </div>
                    <div className="p-3.5 space-y-2.5 font-mono text-xs">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                          Input
                        </div>
                        <pre className="p-2 rounded bg-obsidian-950 border border-obsidian-700/60 text-slate-200 whitespace-pre-wrap">
                          {ex.input}
                        </pre>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                          Output
                        </div>
                        <pre className="p-2 rounded bg-obsidian-950 border border-obsidian-700/60 text-emerald-300 whitespace-pre-wrap">
                          {ex.output}
                        </pre>
                      </div>
                      {ex.explanation && (
                        <div className="font-sans text-xs text-slate-400 pt-0.5">
                          <span className="font-medium text-slate-300">Explanation:</span>{' '}
                          {ex.explanation}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Constraints */}
            {problem.constraints && problem.constraints.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Constraints
                </h2>
                <ul className="space-y-1.5">
                  {problem.constraints.map((c, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 text-xs font-mono text-slate-300 bg-obsidian-850/70 border border-obsidian-700/60 rounded-md px-3 py-1.5"
                    >
                      <span className="text-cyan-400 mt-0.5">›</span>
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {!loading && !error && tab === 'history' && (
          <div className="space-y-2.5">
            {problemHistory.length === 0 ? (
              <div className="py-12 text-center text-slate-500 text-xs space-y-2">
                <History className="w-6 h-6 mx-auto text-slate-600" />
                <div>No runs or submissions in this session yet.</div>
              </div>
            ) : (
              problemHistory.map((entry) => {
                const meta = getVerdictMeta(entry.result.verdict);
                return (
                  <button
                    key={entry.job_id}
                    type="button"
                    onClick={() => onInspectHistory(entry)}
                    className="w-full text-left p-3 rounded-lg border border-obsidian-700/80 bg-obsidian-850 hover:bg-obsidian-800 hover:border-slate-600/80 transition group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${meta.badge}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                        {entry.result.verdict}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 flex items-center gap-1">
                        {formatTime(entry.created_at)}
                        <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-cyan-400 transition" />
                      </span>
                    </div>
                    <div className="mt-2 flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono text-slate-400">
                      <span className="uppercase text-slate-300">{entry.language}</span>
                      <span className="capitalize text-slate-500">{entry.mode}</span>
                      {entry.result.total_count > 0 && (
                        <span>
                          {entry.result.passed_count}/{entry.result.total_count} passed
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
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
    </section>
  );
}

