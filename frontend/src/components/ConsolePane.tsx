import { useEffect, useRef, useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import {
  Activity,
  Check,
  CheckCircle2,
  Clock,
  Columns,
  Copy,
  Cpu,
  FlaskConical,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  SquareCheckBig,
  TerminalSquare,
  Trash2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { formatMB, formatTime } from '../api';
import { CustomTestcase, JudgeResult, StatusEvent } from '../types';
import { getVerdictMeta } from './verdictStyle';

export type ConsoleTab = 'testcase' | 'result' | 'logs';

interface ConsolePaneProps {
  activeTab: ConsoleTab;
  onTabChange: (tab: ConsoleTab) => void;
  events: StatusEvent[];
  currentStage: string | null;
  jobId: string | null;
  result: JudgeResult | null;
  isBusy: boolean;
  elapsedMs: number;
  submitError: string | null;
  testcases: CustomTestcase[];
  selectedInputIdx: number;
  onSelectInputIdx: (idx: number) => void;
  onUpdateTestcase: (id: string, input: string) => void;
  onAddTestcase: () => void;
  onRemoveTestcase: (id: string) => void;
  onRunCustomCase: (stdin: string) => void;
  onCopyText: (label: string, text: string) => void;
  onClearLogs: () => void;
  isMaximized: boolean;
  onToggleMaximize: () => void;
}

const PIPELINE_STEPS = [
  { key: 'Queued', label: 'Queued' },
  { key: 'Container Attached', label: 'Attached' },
  { key: 'Running', label: 'Running' },
  { key: 'Completed', label: 'Done' },
] as const;

const MEMORY_CAP_BYTES = 128 * 1024 * 1024;
const EXEC_TIMEOUT_MS = 3000;

export function ConsolePane({
  activeTab,
  onTabChange,
  events,
  currentStage,
  jobId,
  result,
  isBusy,
  elapsedMs,
  submitError,
  testcases,
  selectedInputIdx,
  onSelectInputIdx,
  onUpdateTestcase,
  onAddTestcase,
  onRemoveTestcase,
  onRunCustomCase,
  onCopyText,
  onClearLogs,
  isMaximized,
  onToggleMaximize,
}: ConsolePaneProps) {
  const [selectedCaseIdx, setSelectedCaseIdx] = useState(0);
  const [showDiff, setShowDiff] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedCaseIdx(0);
    setShowDiff(false);
  }, [jobId, result]);

  useEffect(() => {
    if (activeTab === 'logs') {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [events.length, activeTab]);

  const stageOrder = PIPELINE_STEPS.findIndex((s) => s.key === currentStage);
  const testResults = result?.test_results ?? [];
  const activeResult = testResults[selectedCaseIdx] ?? testResults[0];
  const activeInputCase = testcases[selectedInputIdx] ?? testcases[0];
  const verdictMeta = result ? getVerdictMeta(result.verdict) : null;
  const memPct = result
    ? Math.min(100, Math.round((result.peak_memory_bytes / MEMORY_CAP_BYTES) * 100))
    : 0;
  const elapsedPct = Math.min(100, Math.round((elapsedMs / EXEC_TIMEOUT_MS) * 100));

  // Compute real per-stage deltas from WebSocket event timestamps
  const stageDeltas = events.map((evt, idx) => {
    if (idx === 0) return null;
    const prev = Date.parse(events[idx - 1].timestamp);
    const curr = Date.parse(evt.timestamp);
    if (Number.isNaN(prev) || Number.isNaN(curr)) return null;
    return Math.max(0, curr - prev);
  });

  const handleCopyJobId = () => {
    if (!jobId) return;
    onCopyText('Job ID', jobId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1200);
  };

  return (
    <section className="ide-pane h-full flex flex-col min-w-0 min-h-0">
      {/* LeetCode-style Tab Bar */}
      <div className="h-10 shrink-0 px-2 border-b border-obsidian-700/75 bg-obsidian-800/80 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-0.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => onTabChange('testcase')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium transition shrink-0 ${
              activeTab === 'testcase'
                ? 'bg-obsidian-700/80 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-obsidian-750/60'
            }`}
          >
            <SquareCheckBig className="w-3.5 h-3.5 text-emerald-400" />
            Testcase
          </button>

          <button
            type="button"
            onClick={() => onTabChange('result')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium transition shrink-0 ${
              activeTab === 'result'
                ? 'bg-obsidian-700/80 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-obsidian-750/60'
            }`}
          >
            <TerminalSquare className="w-3.5 h-3.5 text-emerald-400" />
            Test Result
            {isBusy && <Loader2 className="w-3 h-3 animate-spin text-cyan-400" />}
            {!isBusy && result && verdictMeta && (
              <span className={`w-1.5 h-1.5 rounded-full ${verdictMeta.dot}`} />
            )}
          </button>

          <button
            type="button"
            onClick={() => onTabChange('logs')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium transition shrink-0 ${
              activeTab === 'logs'
                ? 'bg-obsidian-700/80 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-obsidian-750/60'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            Live Log
            {events.length > 0 && (
              <span className="text-[10px] font-mono px-1.5 rounded-full bg-obsidian-900 border border-obsidian-700 text-slate-300">
                {events.length}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {jobId && (
            <button
              type="button"
              onClick={handleCopyJobId}
              title={`Copy Job ID: ${jobId}`}
              className="hidden sm:inline-flex items-center gap-1 px-2 h-6 rounded text-[10.5px] font-mono text-slate-500 hover:text-slate-200 hover:bg-obsidian-750 transition"
            >
              {copiedId ? (
                <Check className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              {jobId.slice(0, 8)}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMaximize}
            title={isMaximized ? 'Restore Split' : 'Expand Console'}
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-obsidian-750 transition"
          >
            {isMaximized ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Console Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3.5 text-xs">
        {submitError && (
          <div className="mb-3 p-3 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-200 font-mono">
            {submitError}
          </div>
        )}

        {/* TAB 1: Multi-Case Interactive Testcase Editor */}
        {activeTab === 'testcase' && (
          <div className="h-full flex flex-col gap-3 animate-fade-up">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {testcases.map((tc, idx) => {
                  const selected = idx === selectedInputIdx;
                  return (
                    <div
                      key={tc.id}
                      className={`inline-flex items-center rounded-lg border transition ${
                        selected
                          ? 'bg-obsidian-750 border-obsidian-600 text-white'
                          : 'bg-obsidian-850 border-obsidian-700/70 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectInputIdx(idx)}
                        className="px-3 py-1.5 text-xs font-medium"
                      >
                        {tc.label}
                      </button>
                      {!tc.isSample && testcases.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRemoveTestcase(tc.id)}
                          title="Remove testcase"
                          className="pr-2 pl-0.5 text-slate-500 hover:text-rose-400 transition"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={onAddTestcase}
                  title="Add custom testcase"
                  className="w-7 h-7 inline-flex items-center justify-center rounded-lg border border-dashed border-obsidian-700 text-slate-400 hover:text-white hover:border-slate-500 hover:bg-obsidian-800 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {activeInputCase && (
                <button
                  type="button"
                  onClick={() => onRunCustomCase(activeInputCase.input)}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 disabled:opacity-50 transition"
                >
                  <Play className="w-3 h-3" />
                  Run this input
                </button>
              )}
            </div>

            {activeInputCase && (
              <div className="flex-1 flex flex-col gap-2.5 min-h-[120px]">
                <div className="flex-1 flex flex-col">
                  <label className="text-[11px] font-mono text-slate-400 mb-1.5">
                    stdin =
                  </label>
                  <textarea
                    value={activeInputCase.input}
                    onChange={(e) => onUpdateTestcase(activeInputCase.id, e.target.value)}
                    placeholder="Enter stdin payload..."
                    className="flex-1 min-h-[76px] w-full p-3 rounded-lg bg-obsidian-900 border border-obsidian-700/80 font-mono text-[12.5px] text-slate-100 focus:outline-none focus:border-cyan-500/60 resize-none"
                  />
                </div>

                {activeInputCase.expected !== undefined && activeInputCase.expected !== '' && (
                  <div>
                    <div className="text-[11px] font-mono text-slate-400 mb-1">
                      expected stdout =
                    </div>
                    <pre className="p-2.5 rounded-lg bg-obsidian-900/70 border border-obsidian-700/60 font-mono text-[12.5px] text-emerald-300/90 whitespace-pre-wrap">
                      {activeInputCase.expected}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Test Result (LeetCode + Live Pipeline Stepper + DiffEditor) */}
        {activeTab === 'result' && (
          <>
            {/* Empty State matching LeetCode */}
            {!result && !isBusy && !submitError && (
              <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-slate-500 gap-2">
                <FlaskConical className="w-6 h-6 text-obsidian-600" />
                <div className="text-[13px] text-slate-400">You must run your code first</div>
                <div className="text-[11px] text-slate-500 font-mono">
                  Ctrl+Enter to Run · Ctrl+Shift+Enter to Submit
                </div>
              </div>
            )}

            {/* Live Executing State */}
            {isBusy && !result && (
              <div className="h-full min-h-[150px] flex flex-col justify-center gap-4 max-w-lg mx-auto animate-fade-up">
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center gap-2 text-cyan-300 font-medium text-sm">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {currentStage || 'Dispatching job...'}
                  </div>
                  <span className="font-mono text-xs text-slate-400">
                    {(elapsedMs / 1000).toFixed(1)}s / 3.0s
                  </span>
                </div>

                {/* Progress toward hard 3s execution timeout */}
                <div className="h-1.5 w-full rounded-full bg-obsidian-900 overflow-hidden border border-obsidian-700/60">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      elapsedPct > 80 ? 'bg-amber-400' : 'bg-cyan-400'
                    }`}
                    style={{ width: `${Math.max(8, elapsedPct)}%` }}
                  />
                </div>

                {/* Animated 4-Stage Pipeline Stepper */}
                <div className="grid grid-cols-4 gap-2">
                  {PIPELINE_STEPS.map((step, i) => {
                    const done = stageOrder > i;
                    const active = stageOrder === i || (stageOrder === -1 && i === 0);
                    return (
                      <div
                        key={step.key}
                        className={`px-2 py-2 rounded-lg border text-center font-mono text-[10.5px] transition ${
                          done
                            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                            : active
                              ? 'bg-cyan-500/10 border-cyan-500/45 text-cyan-200'
                              : 'bg-obsidian-900 border-obsidian-700/60 text-slate-500'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1">
                          {done ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : active ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-600" />
                          )}
                          <span>{step.label}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="text-center text-[11px] font-mono text-slate-400">
                  {events[events.length - 1]?.message || 'Provisioning isolated container...'}
                </div>
              </div>
            )}

            {/* Completed State */}
            {result && verdictMeta && (
              <div className="space-y-3.5 animate-fade-up">
                {/* Verdict Headline + Passed Count + Compact Pipeline Pills */}
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <span className={`text-lg font-semibold tracking-tight ${verdictMeta.text}`}>
                      {result.verdict}
                    </span>
                    {result.total_count > 0 && (
                      <span className="text-xs font-mono text-slate-400">
                        {result.passed_count} / {result.total_count} testcases passed
                      </span>
                    )}
                  </div>

                  {/* Mini Pipeline Timeline Pills */}
                  {events.length > 0 && (
                    <div className="hidden lg:flex items-center gap-1 text-[10px] font-mono text-slate-400">
                      {PIPELINE_STEPS.map((s, i) => {
                        const hit = events.some((e) => e.stage === s.key);
                        return (
                          <span
                            key={s.key}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                              hit
                                ? 'bg-obsidian-900 border-obsidian-700 text-slate-300'
                                : 'opacity-40 border-obsidian-700/40 text-slate-600'
                            }`}
                          >
                            {i > 0 && <span className="text-slate-600">›</span>}
                            {s.label}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Telemetry Metric Cards */}
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                  <div className="px-3 py-2.5 rounded-lg bg-obsidian-900 border border-obsidian-700/75">
                    <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-cyan-400" />
                      Runtime
                    </div>
                    <div className="text-sm font-mono font-semibold text-white mt-0.5">
                      {result.max_duration_ms} <span className="text-xs font-normal text-slate-400">ms</span>
                    </div>
                  </div>

                  <div className="px-3 py-2.5 rounded-lg bg-obsidian-900 border border-obsidian-700/75">
                    <div className="text-[10.5px] text-slate-500 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1">
                        <Cpu className="w-3 h-3 text-emerald-400" />
                        Peak Memory
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">{memPct}%</span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-sm font-mono font-semibold text-white">
                        {formatMB(result.peak_memory_bytes)}
                      </span>
                      <div className="flex-1 h-1.5 rounded-full bg-obsidian-750 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            memPct > 85 ? 'bg-rose-400' : memPct > 60 ? 'bg-amber-400' : 'bg-emerald-400'
                          }`}
                          style={{ width: `${Math.max(4, memPct)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="col-span-2 md:col-span-1 px-3 py-2.5 rounded-lg bg-obsidian-900 border border-obsidian-700/75">
                    <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                      <Wrench className="w-3 h-3 text-amber-400" />
                      Compile / Total Exec
                    </div>
                    <div className="text-sm font-mono font-semibold text-white mt-0.5">
                      {result.compile_duration_ms ? `${result.compile_duration_ms}ms` : 'N/A'}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        / {result.total_duration_ms}ms
                      </span>
                    </div>
                  </div>
                </div>

                {/* Compilation Error Output */}
                {result.compile_output && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">
                        Compiler Output
                      </span>
                      <button
                        type="button"
                        onClick={() => onCopyText('Compiler output', result.compile_output!)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 transition"
                      >
                        <Copy className="w-3 h-3" />
                        Copy
                      </button>
                    </div>
                    <pre className="p-3 rounded-lg bg-obsidian-900 border border-rose-500/35 font-mono text-rose-200 whitespace-pre-wrap overflow-x-auto">
                      {result.compile_output}
                    </pre>
                  </div>
                )}

                {result.error_message && !result.compile_output && (
                  <pre className="p-3 rounded-lg bg-obsidian-900 border border-rose-500/35 font-mono text-rose-200 whitespace-pre-wrap">
                    {result.error_message}
                  </pre>
                )}

                {/* Per-Case Results + Diff View */}
                {!result.compile_output && testResults.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {testResults.map((tc, idx) => {
                          const selected = idx === selectedCaseIdx;
                          return (
                            <button
                              key={`${tc.test_case_id}-${idx}`}
                              type="button"
                              onClick={() => {
                                setSelectedCaseIdx(idx);
                                setShowDiff(false);
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-[11.5px] transition ${
                                selected
                                  ? 'bg-obsidian-750 border-obsidian-600 text-white'
                                  : 'bg-obsidian-850 border-obsidian-700/70 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {tc.hidden && <Lock className="w-3 h-3 text-slate-500" />}
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  tc.passed ? 'bg-emerald-400' : 'bg-rose-400'
                                }`}
                              />
                              {tc.test_case_id === 0 ? 'Custom Run' : `Case ${tc.test_case_id}`}
                            </button>
                          );
                        })}
                      </div>

                      {activeResult &&
                        !activeResult.hidden &&
                        activeResult.expected_output !== undefined &&
                        activeResult.expected_output !== '' &&
                        !activeResult.passed && (
                          <button
                            type="button"
                            onClick={() => setShowDiff((v) => !v)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition ${
                              showDiff
                                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                                : 'bg-obsidian-850 border-obsidian-700 text-slate-300 hover:bg-obsidian-750'
                            }`}
                          >
                            <Columns className="w-3 h-3" />
                            {showDiff ? 'Standard View' : 'Side-by-Side Diff'}
                          </button>
                        )}
                    </div>

                    {activeResult &&
                      (activeResult.hidden ? (
                        <div className="p-4 rounded-lg border border-obsidian-700/80 bg-obsidian-900 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <Lock className="w-4 h-4 text-slate-400" />
                            <div>
                              <div className="font-medium text-slate-200">
                                Hidden Test Case #{activeResult.test_case_id} —{' '}
                                <span
                                  className={
                                    activeResult.passed ? 'text-emerald-400' : 'text-rose-400'
                                  }
                                >
                                  {activeResult.verdict}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                Inputs and expected outputs are redacted to prevent leakage.
                              </div>
                            </div>
                          </div>
                          <div className="font-mono text-[11px] text-slate-400 flex items-center gap-3 shrink-0">
                            <span>{activeResult.duration_ms}ms</span>
                            <span>{formatMB(activeResult.memory_bytes)}</span>
                          </div>
                        </div>
                      ) : showDiff && activeResult.expected_output !== undefined ? (
                        <div className="rounded-lg border border-obsidian-700 overflow-hidden h-[170px]">
                          <DiffEditor
                            height="100%"
                            theme="aegis-obsidian"
                            language="plaintext"
                            original={activeResult.expected_output}
                            modified={activeResult.stdout ?? ''}
                            options={{
                              readOnly: true,
                              minimap: { enabled: false },
                              renderSideBySide: true,
                              fontSize: 12.5,
                              scrollBeyondLastLine: false,
                              automaticLayout: true,
                            }}
                          />
                        </div>
                      ) : (
                        <div className="space-y-2.5 font-mono">
                          <div className="flex items-center gap-3 text-[11px] text-slate-400">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                activeResult.passed ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {activeResult.passed ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <XCircle className="w-3 h-3" />
                              )}
                              {activeResult.verdict}
                            </span>
                            <span>exit: {activeResult.exit_code}</span>
                            <span>{activeResult.duration_ms}ms</span>
                            <span>{formatMB(activeResult.memory_bytes)}</span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-[10.5px] text-slate-500">Output</span>
                                <button
                                  type="button"
                                  onClick={() => onCopyText('Output', activeResult.stdout ?? '')}
                                  className="text-[10.5px] text-slate-500 hover:text-slate-200 transition"
                                >
                                  Copy
                                </button>
                              </div>
                              <pre
                                className={`p-2.5 rounded-lg bg-obsidian-900 border whitespace-pre-wrap min-h-[46px] ${
                                  activeResult.passed
                                    ? 'border-obsidian-700/80 text-slate-100'
                                    : 'border-rose-500/35 text-rose-200'
                                }`}
                              >
                                {activeResult.stdout || '(empty)'}
                              </pre>
                            </div>

                            {activeResult.expected_output !== undefined &&
                              activeResult.expected_output !== '' && (
                                <div>
                                  <div className="text-[10.5px] text-slate-500 mb-1">Expected</div>
                                  <pre className="p-2.5 rounded-lg bg-obsidian-900 border border-obsidian-700/80 text-emerald-300 whitespace-pre-wrap min-h-[46px]">
                                    {activeResult.expected_output}
                                  </pre>
                                </div>
                              )}
                          </div>

                          {activeResult.stderr && (
                            <div>
                              <div className="text-[10.5px] text-rose-400 mb-1">stderr</div>
                              <pre className="p-2.5 rounded-lg bg-obsidian-900 border border-rose-500/30 text-rose-200 whitespace-pre-wrap">
                                {activeResult.stderr}
                              </pre>
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* TAB 3: Live WebSocket Event Log */}
        {activeTab === 'logs' && (
          <div className="space-y-2 animate-fade-up">
            <div className="flex items-center justify-between pb-1">
              <span className="text-[11px] font-mono text-slate-400">
                Redis Pub/Sub → WebSocket event trace
              </span>
              {events.length > 0 && (
                <button
                  type="button"
                  onClick={onClearLogs}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-slate-400 hover:text-rose-300 hover:bg-obsidian-800 transition"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>

            {events.length === 0 ? (
              <div className="py-12 text-center text-slate-500 font-mono">
                Run or submit code to watch live container events stream here.
              </div>
            ) : (
              <div className="space-y-1.5 font-mono text-[11.5px]">
                {events.map((evt, i) => (
                  <div
                    key={`${evt.job_id}-${evt.stage}-${i}`}
                    className="px-3 py-2 rounded-lg bg-obsidian-900 border border-obsidian-700/65 flex items-start gap-3"
                  >
                    <span className="text-slate-500 shrink-0">{formatTime(evt.timestamp)}</span>
                    <span
                      className={`font-semibold shrink-0 w-36 ${
                        evt.terminal
                          ? evt.result?.verdict === 'Accepted' || evt.result?.verdict === 'Executed'
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                          : 'text-cyan-400'
                      }`}
                    >
                      {evt.stage}
                    </span>
                    <span className="text-slate-300 flex-1 break-words">{evt.message}</span>
                    {stageDeltas[i] !== null && (
                      <span className="text-[10.5px] text-slate-500 shrink-0">
                        +{stageDeltas[i]}ms
                      </span>
                    )}
                  </div>
                ))}
                <div ref={logEndRef} />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
