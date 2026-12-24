import { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  FlaskConical,
  Loader2,
  Lock,
  Play,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import { formatMB, formatTime } from '../api';
import { JudgeResult, StatusEvent } from '../types';
import { getVerdictMeta } from './verdictStyle';

export type ConsoleTab = 'tests' | 'custom' | 'logs';

interface ConsolePaneProps {
  activeTab: ConsoleTab;
  onTabChange: (tab: ConsoleTab) => void;
  events: StatusEvent[];
  currentStage: string | null;
  jobId: string | null;
  result: JudgeResult | null;
  isBusy: boolean;
  submitError: string | null;
  customInput: string;
  onCustomInputChange: (value: string) => void;
  onRunCustom: () => void;
}

const PIPELINE_STEPS = [
  { key: 'Queued', label: 'Queued' },
  { key: 'Container Attached', label: 'Container Attached' },
  { key: 'Running', label: 'Running' },
  { key: 'Completed', label: 'Completed' },
] as const;

const MEMORY_CAP_BYTES = 128 * 1024 * 1024;

export function ConsolePane({
  activeTab,
  onTabChange,
  events,
  currentStage,
  jobId,
  result,
  isBusy,
  submitError,
  customInput,
  onCustomInputChange,
  onRunCustom,
}: ConsolePaneProps) {
  const [selectedCaseIdx, setSelectedCaseIdx] = useState(0);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    setSelectedCaseIdx(0);
  }, [jobId, result]);

  const stageOrder = PIPELINE_STEPS.findIndex((s) => s.key === currentStage);
  const testResults = result?.test_results ?? [];
  const activeTest = testResults[selectedCaseIdx] ?? testResults[0];
  const verdictMeta = result ? getVerdictMeta(result.verdict) : null;
  const memPct = result
    ? Math.min(100, Math.round((result.peak_memory_bytes / MEMORY_CAP_BYTES) * 100))
    : 0;

  const handleCopyJobId = async () => {
    if (!jobId) return;
    try {
      await navigator.clipboard.writeText(jobId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1200);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <section className="h-full flex flex-col bg-obsidian-900 border-t border-obsidian-700/80 min-w-0 min-h-0">
      {/* Live Pipeline Stepper Header */}
      <div className="shrink-0 px-3 py-2 border-b border-obsidian-700/80 bg-obsidian-900 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
          {PIPELINE_STEPS.map((step, i) => {
            const isCompletedStage =
              stageOrder > i || (step.key === 'Completed' && currentStage === 'Completed');
            const isActiveStage =
              isBusy &&
              ((stageOrder === i && step.key !== 'Completed') ||
                (stageOrder === -1 && i === 0));
            const isFailedEnd =
              step.key === 'Completed' &&
              result &&
              result.verdict !== 'Accepted' &&
              result.verdict !== 'Executed';

            let pillClass = 'border-obsidian-700/70 bg-obsidian-850 text-slate-500';
            if (isCompletedStage && !isFailedEnd) {
              pillClass = 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300';
            } else if (isCompletedStage && isFailedEnd) {
              pillClass = 'border-rose-500/35 bg-rose-500/10 text-rose-300';
            } else if (isActiveStage) {
              pillClass = 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200';
            }

            return (
              <div key={step.key} className="flex items-center gap-1 sm:gap-1.5">
                <div
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10.5px] font-mono transition ${pillClass}`}
                >
                  {isActiveStage ? (
                    <Loader2 className="w-3 h-3 animate-spin text-cyan-400" />
                  ) : isCompletedStage ? (
                    isFailedEnd ? (
                      <XCircle className="w-3 h-3 text-rose-400" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    )
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-600" />
                  )}
                  <span className="hidden sm:inline">{step.label}</span>
                  <span className="sm:hidden">{step.label.split(' ')[0]}</span>
                </div>
                {i < PIPELINE_STEPS.length - 1 && (
                  <div
                    className={`w-3 h-px ${
                      stageOrder > i ? 'bg-emerald-500/50' : 'bg-obsidian-700'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>

        {jobId && (
          <button
            type="button"
            onClick={handleCopyJobId}
            className="inline-flex items-center gap-1 text-[10.5px] font-mono text-slate-500 hover:text-slate-300 transition"
            title={`Copy full job ID: ${jobId}`}
          >
            {copiedId ? (
              <Check className="w-3 h-3 text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            {jobId.slice(0, 8)}
          </button>
        )}
      </div>

      {/* Console Tabs + Telemetry Bar */}
      <div className="shrink-0 h-10 px-2 border-b border-obsidian-700/80 bg-obsidian-850/70 flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onTabChange('tests')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium transition ${
              activeTab === 'tests'
                ? 'bg-obsidian-800 text-slate-100 border border-obsidian-700'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5 text-cyan-400" />
            Test Results
          </button>
          <button
            type="button"
            onClick={() => onTabChange('custom')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium transition ${
              activeTab === 'custom'
                ? 'bg-obsidian-800 text-slate-100 border border-obsidian-700'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 text-slate-400" />
            Custom Input
          </button>
          <button
            type="button"
            onClick={() => onTabChange('logs')}
            className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium transition ${
              activeTab === 'logs'
                ? 'bg-obsidian-800 text-slate-100 border border-obsidian-700'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-slate-400" />
            Live Log
            {events.length > 0 && (
              <span className="text-[10px] font-mono px-1 rounded bg-obsidian-700 text-slate-300">
                {events.length}
              </span>
            )}
          </button>
        </div>

        {/* Telemetry Summary */}
        {result && verdictMeta && (
          <div className="flex items-center gap-3 pr-1 text-[11px] font-mono shrink-0">
            <span
              className={`px-2 py-0.5 rounded-full border font-semibold ${verdictMeta.badge}`}
            >
              {result.verdict}
              {result.total_count > 0 && ` · ${result.passed_count}/${result.total_count}`}
            </span>
            {result.compile_duration_ms !== undefined && result.compile_duration_ms > 0 && (
              <span className="hidden md:inline-flex items-center gap-1 text-slate-400">
                <Wrench className="w-3 h-3 text-slate-500" />
                {result.compile_duration_ms}ms
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-slate-300">
              <Clock className="w-3 h-3 text-cyan-400" />
              {result.max_duration_ms}ms
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <Cpu className="w-3 h-3 text-emerald-400" />
              {formatMB(result.peak_memory_bytes)}
              <span className="hidden xl:inline-flex w-12 h-1.5 rounded-full bg-obsidian-700 overflow-hidden">
                <span
                  className={`h-full rounded-full transition-all ${
                    memPct > 85 ? 'bg-rose-400' : memPct > 60 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${memPct}%` }}
                />
              </span>
            </span>
          </div>
        )}
      </div>

      {/* Console Body */}
      <div className="flex-1 overflow-y-auto p-3.5 text-xs">
        {submitError && (
          <div className="mb-3 p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-200 font-mono">
            {submitError}
          </div>
        )}

        {/* TAB 1: Test Results */}
        {activeTab === 'tests' && (
          <>
            {!result && !isBusy && !submitError && (
              <div className="h-full min-h-[120px] flex flex-col items-center justify-center text-slate-500 gap-2">
                <FlaskConical className="w-6 h-6 text-slate-600" />
                <div>Click <span className="text-slate-300 font-medium">Run</span> for sample tests or <span className="text-emerald-400 font-medium">Submit</span> to judge against hidden cases.</div>
              </div>
            )}

            {isBusy && !result && (
              <div className="h-full min-h-[120px] flex flex-col items-center justify-center text-cyan-300 gap-2 font-mono">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>{events[events.length - 1]?.message || 'Executing in isolated container...'}</span>
              </div>
            )}

            {result && result.compile_output && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">
                  Compiler Output
                </div>
                <pre className="p-3 rounded-lg bg-obsidian-950 border border-rose-500/30 font-mono text-rose-200 whitespace-pre-wrap overflow-x-auto">
                  {result.compile_output}
                </pre>
              </div>
            )}

            {result && result.error_message && !result.compile_output && (
              <div className="p-3 rounded-lg bg-obsidian-950 border border-rose-500/30 font-mono text-rose-200 whitespace-pre-wrap">
                {result.error_message}
              </div>
            )}

            {result && !result.compile_output && testResults.length > 0 && (
              <div className="space-y-3">
                {/* Case Pills */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {testResults.map((tc, idx) => {
                    const selected = idx === selectedCaseIdx;
                    return (
                      <button
                        key={`${tc.test_case_id}-${idx}`}
                        type="button"
                        onClick={() => setSelectedCaseIdx(idx)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-mono text-[11px] transition ${
                          selected
                            ? 'bg-obsidian-800 border-cyan-500/50 text-white'
                            : 'bg-obsidian-850 border-obsidian-700/80 text-slate-400 hover:text-slate-200'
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

                {/* Selected Case Detail */}
                {activeTest && (
                  activeTest.hidden ? (
                    <div className="p-4 rounded-lg border border-obsidian-700/80 bg-obsidian-850 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Lock className="w-4 h-4 text-slate-400" />
                        <div>
                          <div className="font-medium text-slate-200">
                            Hidden Test Case #{activeTest.test_case_id} —{' '}
                            <span className={activeTest.passed ? 'text-emerald-400' : 'text-rose-400'}>
                              {activeTest.verdict}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Input and expected output are redacted by the judge.
                          </div>
                        </div>
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 flex items-center gap-3 shrink-0">
                        <span>{activeTest.duration_ms}ms</span>
                        <span>{formatMB(activeTest.memory_bytes)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5 font-mono">
                      <div className="flex items-center gap-3 text-[11px] text-slate-400">
                        <span className={activeTest.passed ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                          {activeTest.verdict}
                        </span>
                        <span>exit: {activeTest.exit_code}</span>
                        <span>time: {activeTest.duration_ms}ms</span>
                        <span>mem: {formatMB(activeTest.memory_bytes)}</span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {activeTest.expected_output !== undefined && activeTest.expected_output !== '' && (
                          <div>
                            <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                              Expected Output
                            </div>
                            <pre className="p-2.5 rounded-lg bg-obsidian-950 border border-obsidian-700/70 text-emerald-300 whitespace-pre-wrap min-h-[42px]">
                              {activeTest.expected_output}
                            </pre>
                          </div>
                        )}
                        <div className={activeTest.expected_output ? '' : 'md:col-span-2'}>
                          <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                            Actual Output (stdout)
                          </div>
                          <pre
                            className={`p-2.5 rounded-lg bg-obsidian-950 border whitespace-pre-wrap min-h-[42px] ${
                              activeTest.passed
                                ? 'border-obsidian-700/70 text-slate-200'
                                : 'border-rose-500/35 text-rose-200'
                            }`}
                          >
                            {activeTest.stdout || '(empty)'}
                          </pre>
                        </div>
                      </div>

                      {activeTest.stderr && (
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-rose-400 mb-1">
                            stderr
                          </div>
                          <pre className="p-2.5 rounded-lg bg-obsidian-950 border border-rose-500/30 text-rose-200 whitespace-pre-wrap">
                            {activeTest.stderr}
                          </pre>
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>
            )}
          </>
        )}

        {/* TAB 2: Custom Input */}
        {activeTab === 'custom' && (
          <div className="space-y-3 h-full flex flex-col">
            <div className="flex items-center justify-between">
              <label
                htmlFor="custom-stdin"
                className="text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Custom stdin (Base64-injected into sandbox)
              </label>
              <button
                type="button"
                onClick={onRunCustom}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 disabled:opacity-50 transition"
              >
                {isBusy ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
                Run Custom Input
              </button>
            </div>
            <textarea
              id="custom-stdin"
              value={customInput}
              onChange={(e) => onCustomInputChange(e.target.value)}
              placeholder="Enter stdin payload here..."
              className="flex-1 min-h-[100px] w-full p-3 rounded-lg bg-obsidian-950 border border-obsidian-700/80 font-mono text-xs text-slate-200 focus:outline-none focus:border-cyan-500/60 resize-none"
            />
          </div>
        )}

        {/* TAB 3: Live WebSocket Event Log */}
        {activeTab === 'logs' && (
          <div className="space-y-1.5 font-mono text-[11.5px]">
            {events.length === 0 ? (
              <div className="py-10 text-center text-slate-500">
                Submit or run code to watch live Redis Pub/Sub events stream via WebSocket.
              </div>
            ) : (
              events.map((evt, i) => (
                <div
                  key={`${evt.job_id}-${evt.stage}-${i}`}
                  className="px-3 py-1.5 rounded bg-obsidian-950 border border-obsidian-700/60 flex items-start gap-3"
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
                  <span className="text-slate-300 break-words">{evt.message}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}

