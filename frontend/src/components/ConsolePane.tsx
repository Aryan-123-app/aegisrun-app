import { useEffect, useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import {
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
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { formatMB } from '../api';
import { CustomTestcase, JudgeResult } from '../types';
import { getVerdictMeta } from './verdictStyle';

export type ConsoleTab = 'testcase' | 'result';

interface ConsolePaneProps {
  activeTab: ConsoleTab;
  onTabChange: (tab: ConsoleTab) => void;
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
  isMaximized: boolean;
  onToggleMaximize: () => void;
}

const MEMORY_CAP_BYTES = 128 * 1024 * 1024;
const EXEC_TIMEOUT_MS = 3000;

export function ConsolePane({
  activeTab,
  onTabChange,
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
  isMaximized,
  onToggleMaximize,
}: ConsolePaneProps) {
  const [selectedCaseIdx, setSelectedCaseIdx] = useState(0);
  const [showDiff, setShowDiff] = useState(false);

  useEffect(() => {
    setSelectedCaseIdx(0);
    setShowDiff(false);
  }, [result]);

  const testResults = result?.test_results ?? [];
  const activeResult = testResults[selectedCaseIdx] ?? testResults[0];
  const activeInputCase = testcases[selectedInputIdx] ?? testcases[0];
  const verdictMeta = result ? getVerdictMeta(result.verdict) : null;
  const memPct = result
    ? Math.min(100, Math.round((result.peak_memory_bytes / MEMORY_CAP_BYTES) * 100))
    : 0;
  const elapsedPct = Math.min(96, Math.round((elapsedMs / EXEC_TIMEOUT_MS) * 100));

  return (
    <section className="ide-pane h-full flex flex-col min-w-0 min-h-0">
      {/* Clean LeetCode-style Tab Bar */}
      <div className="h-10 shrink-0 px-2 border-b border-obsidian-700/75 bg-obsidian-800/80 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-0.5">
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
        </div>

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

      {/* Console Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3.5 text-xs">
        {submitError && (
          <div className="mb-3 p-3 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-200 font-mono">
            {submitError}
          </div>
        )}

        {/* TAB 1: Interactive Testcase Editor */}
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
                    placeholder="Enter input..."
                    className="flex-1 min-h-[76px] w-full p-3 rounded-lg bg-obsidian-900 border border-obsidian-700/80 font-mono text-[12.5px] text-slate-100 focus:outline-none focus:border-cyan-500/60 resize-none"
                  />
                </div>

                {activeInputCase.expected !== undefined && activeInputCase.expected !== '' && (
                  <div>
                    <div className="text-[11px] font-mono text-slate-400 mb-1">
                      expected output =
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

        {/* TAB 2: Test Result */}
        {activeTab === 'result' && (
          <>
            {!result && !isBusy && !submitError && (
              <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-slate-500 gap-2">
                <FlaskConical className="w-6 h-6 text-obsidian-600" />
                <div className="text-[13px] text-slate-400">You must run your code first</div>
                <div className="text-[11px] text-slate-500 font-mono">
                  Ctrl+Enter to Run · Ctrl+Shift+Enter to Submit
                </div>
              </div>
            )}

            {isBusy && !result && (
              <div className="h-full min-h-[140px] flex flex-col justify-center gap-3 max-w-md mx-auto animate-fade-up">
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center gap-2 text-cyan-300 font-medium text-sm">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Evaluating your solution...
                  </div>
                  <span className="font-mono text-xs text-slate-400">
                    {(elapsedMs / 1000).toFixed(1)}s
                  </span>
                </div>

                <div className="h-1.5 w-full rounded-full bg-obsidian-900 overflow-hidden border border-obsidian-700/60">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      elapsedPct > 80 ? 'bg-amber-400' : 'bg-cyan-400'
                    }`}
                    style={{ width: `${Math.max(10, elapsedPct)}%` }}
                  />
                </div>
              </div>
            )}

            {result && verdictMeta && (
              <div className="space-y-3.5 animate-fade-up">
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

                {/* Clean Runtime & Memory Cards */}
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                  <div className="px-3 py-2.5 rounded-lg bg-obsidian-900 border border-obsidian-700/75">
                    <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-cyan-400" />
                      Runtime
                    </div>
                    <div className="text-sm font-mono font-semibold text-white mt-0.5">
                      {result.max_duration_ms}{' '}
                      <span className="text-xs font-normal text-slate-400">ms</span>
                    </div>
                  </div>

                  {result.peak_memory_bytes > 0 && (
                    <div className="px-3 py-2.5 rounded-lg bg-obsidian-900 border border-obsidian-700/75">
                      <div className="text-[10.5px] text-slate-500 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1">
                          <Cpu className="w-3 h-3 text-emerald-400" />
                          Memory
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
                  )}

                  {result.compile_duration_ms !== undefined && result.compile_duration_ms > 0 && (
                    <div className="px-3 py-2.5 rounded-lg bg-obsidian-900 border border-obsidian-700/75">
                      <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                        <Wrench className="w-3 h-3 text-amber-400" />
                        Compile Time
                      </div>
                      <div className="text-sm font-mono font-semibold text-white mt-0.5">
                        {result.compile_duration_ms}{' '}
                        <span className="text-xs font-normal text-slate-400">ms</span>
                      </div>
                    </div>
                  )}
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

                {/* Per-Case Results + Side-by-Side Diff */}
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
                            </div>
                          </div>
                          <div className="font-mono text-[11px] text-slate-400 flex items-center gap-3 shrink-0">
                            <span>{activeResult.duration_ms}ms</span>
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
                            <span>{activeResult.duration_ms}ms</span>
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
                              <div className="text-[10.5px] text-rose-400 mb-1">Error</div>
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
      </div>
    </section>
  );
}
