import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchHealth,
  fetchProblems,
  fetchSubmissionSnapshot,
  openJobSocket,
  submitCode,
} from './api';
import { ConsolePane, ConsoleTab } from './components/ConsolePane';
import { EditorPane } from './components/EditorPane';
import { Header } from './components/Header';
import { ProblemPane } from './components/ProblemPane';
import {
  HealthResponse,
  HistoryEntry,
  JudgeResult,
  Language,
  Problem,
  StatusEvent,
  SubmissionMode,
} from './types';

const DRAFT_STORAGE_KEY = 'aegisrun.drafts.v1';

function loadDrafts(): Record<string, string> {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export default function App() {
  const [problems, setProblems] = useState<Problem[]>([]);
  const [problemsLoading, setProblemsLoading] = useState(true);
  const [problemsError, setProblemsError] = useState<string | null>(null);

  const [activeProblemId, setActiveProblemId] = useState<string>('');
  const [language, setLanguage] = useState<Language>('python');
  const [drafts, setDrafts] = useState<Record<string, string>>(loadDrafts);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);

  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('tests');
  const [customInput, setCustomInput] = useState('');

  const [isBusy, setIsBusy] = useState(false);
  const [activeMode, setActiveMode] = useState<SubmissionMode | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [events, setEvents] = useState<StatusEvent[]>([]);
  const [currentStage, setCurrentStage] = useState<string | null>(null);
  const [result, setResult] = useState<JudgeResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  // Resizable 3-pane split percentages
  const [leftPct, setLeftPct] = useState(36);
  const [editorPct, setEditorPct] = useState(58);
  const containerRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const activeProblem = problems.find((p) => p.id === activeProblemId) ?? null;
  const draftKey = `${activeProblemId}:${language}`;
  const currentCode =
    drafts[draftKey] ?? activeProblem?.starter_code?.[language] ?? '';

  const cleanupStreams = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.onmessage = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => cleanupStreams, [cleanupStreams]);

  // Persist code drafts
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(drafts));
    } catch {
      // storage quota exceeded
    }
  }, [drafts]);

  // Load problems on mount
  useEffect(() => {
    let cancelled = false;
    setProblemsLoading(true);
    fetchProblems()
      .then((list) => {
        if (cancelled) return;
        setProblems(list);
        setProblemsError(null);
        if (list.length > 0) {
          setActiveProblemId(list[0].id);
          if (list[0].examples?.[0]) {
            setCustomInput(list[0].examples[0].input);
          }
        }
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setProblemsError(err.message);
      })
      .finally(() => {
        if (!cancelled) setProblemsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Poll API/Redis health
  useEffect(() => {
    let cancelled = false;
    const check = () => {
      fetchHealth()
        .then((h) => {
          if (!cancelled) {
            setHealth(h);
            setHealthError(false);
          }
        })
        .catch(() => {
          if (!cancelled) setHealthError(true);
        });
    };
    check();
    const id = window.setInterval(check, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  const handleSelectProblem = (id: string) => {
    setActiveProblemId(id);
    const next = problems.find((p) => p.id === id);
    if (next?.examples?.[0]) {
      setCustomInput(next.examples[0].input);
    }
  };

  const handleCodeChange = (val: string) => {
    setDrafts((prev) => ({ ...prev, [draftKey]: val }));
  };

  const handleReset = () => {
    if (!activeProblem) return;
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[draftKey];
      return next;
    });
  };

  const executeJob = useCallback(
    async (mode: SubmissionMode) => {
      if (isBusy || !activeProblem) return;
      cleanupStreams();

      setIsBusy(true);
      setActiveMode(mode);
      setSubmitError(null);
      setResult(null);
      setEvents([]);
      setCurrentStage('Queued');
      setJobId(null);
      setConsoleTab('tests');

      const collectedEvents: StatusEvent[] = [];

      const handleEvent = (evt: StatusEvent) => {
        setCurrentStage(evt.stage);
        setEvents((prev) => {
          const dup = prev.some(
            (e) => e.stage === evt.stage && e.timestamp === evt.timestamp,
          );
          if (dup) return prev;
          const next = [...prev, evt];
          collectedEvents.splice(0, collectedEvents.length, ...next);
          return next;
        });

        if (evt.terminal) {
          cleanupStreams();
          setIsBusy(false);
          if (evt.result) {
            setResult(evt.result);
            setHistory((prev) => [
              {
                job_id: evt.job_id,
                problem_id: activeProblem.id,
                problem_title: activeProblem.title,
                language,
                mode,
                result: evt.result!,
                events: [...collectedEvents],
                created_at: new Date().toISOString(),
              },
              ...prev.slice(0, 29),
            ]);
          }
        }
      };

      const startPollingFallback = (id: string) => {
        if (pollTimerRef.current !== null) return;
        pollTimerRef.current = window.setInterval(async () => {
          try {
            const snap = await fetchSubmissionSnapshot(id);
            if (snap) handleEvent(snap);
          } catch {
            // keep retrying briefly
          }
        }, 700);
      };

      try {
        const resp = await submitCode({
          problem_id: mode === 'custom' ? undefined : activeProblem.id,
          mode,
          language,
          source_code: currentCode,
          custom_input: mode === 'custom' ? customInput : undefined,
        });

        setJobId(resp.job_id);
        let receivedTerminal = false;

        wsRef.current = openJobSocket(resp.ws_url, {
          onEvent: (evt) => {
            if (evt.terminal) receivedTerminal = true;
            handleEvent(evt);
          },
          onError: () => {
            if (!receivedTerminal) startPollingFallback(resp.job_id);
          },
          onClose: () => {
            if (!receivedTerminal) startPollingFallback(resp.job_id);
          },
        });
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Submission failed');
        setIsBusy(false);
        setCurrentStage(null);
      }
    },
    [activeProblem, cleanupStreams, currentCode, customInput, isBusy, language],
  );

  // Horizontal splitter drag (Problem pane | Editor+Console)
  const startHorizontalDrag = () => {
    const onMove = (e: MouseEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setLeftPct(Math.min(55, Math.max(22, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Vertical splitter drag (Monaco Editor | Console)
  const startVerticalDrag = () => {
    const onMove = (e: MouseEvent) => {
      const rect = rightPaneRef.current?.getBoundingClientRect();
      if (!rect) return;
      const pct = ((e.clientY - rect.top) / rect.height) * 100;
      setEditorPct(Math.min(80, Math.max(28, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = 'row-resize';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleUseExampleInput = (input: string) => {
    setCustomInput(input);
    setConsoleTab('custom');
  };

  const handleInspectHistory = (entry: HistoryEntry) => {
    setJobId(entry.job_id);
    setResult(entry.result);
    setEvents(entry.events);
    setCurrentStage('Completed');
    setSubmitError(null);
    setConsoleTab('tests');
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-obsidian-950 text-slate-200 overflow-hidden">
      <Header
        problems={problems}
        activeProblem={activeProblem}
        onSelectProblem={handleSelectProblem}
        language={language}
        onSelectLanguage={setLanguage}
        health={health}
        healthError={healthError}
        isBusy={isBusy}
        activeMode={activeMode}
        onRun={() => executeJob(consoleTab === 'custom' ? 'custom' : 'run')}
        onSubmit={() => executeJob('submit')}
        onReset={handleReset}
      />

      {/* 3-Pane Resizable Workspace */}
      <main ref={containerRef} className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Pane: Problem Description & Session History */}
        <div style={{ width: `${leftPct}%` }} className="h-full min-w-0 shrink-0">
          <ProblemPane
            problem={activeProblem}
            loading={problemsLoading}
            error={problemsError}
            history={history}
            onUseExampleInput={handleUseExampleInput}
            onInspectHistory={handleInspectHistory}
          />
        </div>

        {/* Horizontal Resize Handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          onMouseDown={startHorizontalDrag}
          className="w-1 shrink-0 cursor-col-resize bg-obsidian-950 hover:bg-cyan-500/50 active:bg-cyan-400 transition-colors"
        />

        {/* Right Column: Monaco Editor (top) + Live Telemetry Console (bottom) */}
        <div ref={rightPaneRef} className="flex-1 flex flex-col min-w-0 min-h-0">
          <div style={{ height: `${editorPct}%` }} className="min-h-0 shrink-0">
            <EditorPane
              language={language}
              code={currentCode}
              onChange={handleCodeChange}
              onRunShortcut={() => executeJob(consoleTab === 'custom' ? 'custom' : 'run')}
              onSubmitShortcut={() => executeJob('submit')}
            />
          </div>

          {/* Vertical Resize Handle */}
          <div
            role="separator"
            aria-orientation="horizontal"
            onMouseDown={startVerticalDrag}
            className="h-1 shrink-0 cursor-row-resize bg-obsidian-950 hover:bg-cyan-500/50 active:bg-cyan-400 transition-colors"
          />

          <div className="flex-1 min-h-0">
            <ConsolePane
              activeTab={consoleTab}
              onTabChange={setConsoleTab}
              events={events}
              currentStage={currentStage}
              jobId={jobId}
              result={result}
              isBusy={isBusy}
              submitError={submitError}
              customInput={customInput}
              onCustomInputChange={setCustomInput}
              onRunCustom={() => executeJob('custom')}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

