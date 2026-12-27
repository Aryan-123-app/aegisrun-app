import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchHealth,
  fetchProblems,
  fetchSubmissionSnapshot,
  openJobSocket,
  submitCode,
} from './api';
import { CommandPalette } from './components/CommandPalette';
import { ConsolePane, ConsoleTab } from './components/ConsolePane';
import { DiffModal } from './components/DiffModal';
import { EditorPane } from './components/EditorPane';
import { Header } from './components/Header';
import { ProblemDrawer } from './components/ProblemDrawer';
import { ProblemPane } from './components/ProblemPane';
import { SettingsModal } from './components/SettingsModal';
import { SnowfallOverlay } from './components/SnowfallOverlay';
import { ToastStack } from './components/ToastStack';
import { AttackPreset } from './data/presets';
import { STARTER_TEMPLATES, wrapWithDriver } from './data/solutions';
import {
  CustomTestcase,
  EditorSettings,
  HealthResponse,
  HistoryEntry,
  JudgeResult,
  Language,
  Problem,
  StatusEvent,
  SubmissionMode,
  ToastMessage,
} from './types';

const DRAFT_KEY = 'aegisrun.drafts.v2';
const SOLVED_KEY = 'aegisrun.solved.v1';
const STARRED_KEY = 'aegisrun.starred.v1';
const HISTORY_KEY = 'aegisrun.history.v2';
const SETTINGS_KEY = 'aegisrun.settings.v1';

const DEFAULT_SETTINGS: EditorSettings = {
  fontSize: 13.5,
  tabSize: 4,
  wordWrap: 'off',
  minimap: false,
  lineNumbers: 'on',
  fontLigatures: true,
  snowfall: true,
};

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function buildInitialTestcases(problem: Problem | null): CustomTestcase[] {
  if (!problem?.examples?.length) {
    return [{ id: 'custom-1', label: 'Case 1', input: '' }];
  }
  return problem.examples.map((ex, idx) => ({
    id: `sample-${problem.id}-${idx + 1}`,
    label: `Case ${idx + 1}`,
    input: ex.input,
    expected: ex.output,
    isSample: true,
  }));
}

export default function App() {
  const [problems, setProblems] = useState<Problem[]>([]);
  const [problemsLoading, setProblemsLoading] = useState(true);
  const [problemsError, setProblemsError] = useState<string | null>(null);

  const [activeProblemId, setActiveProblemId] = useState('');
  const [language, setLanguage] = useState<Language>('python');
  const [drafts, setDrafts] = useState<Record<string, string>>(() => readJSON(DRAFT_KEY, {}));
  const [solvedArr, setSolvedArr] = useState<string[]>(() => readJSON(SOLVED_KEY, []));
  const [starredArr, setStarredArr] = useState<string[]>(() => readJSON(STARRED_KEY, []));
  const [history, setHistory] = useState<HistoryEntry[]>(() => readJSON(HISTORY_KEY, []));
  const [settings, setSettings] = useState<EditorSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...readJSON<Partial<EditorSettings>>(SETTINGS_KEY, {}),
  }));

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);

  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('testcase');
  const [testcases, setTestcases] = useState<CustomTestcase[]>([
    { id: 'custom-1', label: 'Case 1', input: '' },
  ]);
  const [selectedInputIdx, setSelectedInputIdx] = useState(0);

  const [isBusy, setIsBusy] = useState(false);
  const [activeMode, setActiveMode] = useState<SubmissionMode | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [events, setEvents] = useState<StatusEvent[]>([]);
  const [currentStage, setCurrentStage] = useState<string | null>(null);
  const [result, setResult] = useState<JudgeResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  // Overlays & layout state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMode, setSettingsMode] = useState<'settings' | 'shortcuts'>('settings');
  const [diffEntry, setDiffEntry] = useState<HistoryEntry | null>(null);
  const [maximizedPane, setMaximizedPane] = useState<'none' | 'problem' | 'editor' | 'console'>('none');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Resizable split ratios
  const [leftPct, setLeftPct] = useState(40);
  const [editorPct, setEditorPct] = useState(56);
  const mainRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const jobStartRef = useRef<number>(0);

  const solvedIds = useMemo(() => new Set(solvedArr), [solvedArr]);
  const starredIds = useMemo(() => new Set(starredArr), [starredArr]);
  const activeProblem = problems.find((p) => p.id === activeProblemId) ?? null;
  const draftKey = `${activeProblemId}:${language}`;
  const currentCode =
    drafts[draftKey] ??
    STARTER_TEMPLATES[activeProblemId]?.[language] ??
    activeProblem?.starter_code?.[language] ??
    '';
  const hasDraft = Object.prototype.hasOwnProperty.call(drafts, draftKey);

  const pushToast = useCallback(
    (title: string, tone: ToastMessage['tone'] = 'info', description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3000);
    },
    [],
  );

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

  // Remove legacy v1 submission history once so old Run entries are cleared cleanly.
  useEffect(() => {
    try { localStorage.removeItem('aegisrun.history.v1'); } catch { /* ignore */ }
  }, []);

  // Persist user data locally
  useEffect(() => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts)); } catch { /* ignore */ }
  }, [drafts]);
  useEffect(() => {
    try { localStorage.setItem(SOLVED_KEY, JSON.stringify(solvedArr)); } catch { /* ignore */ }
  }, [solvedArr]);
  useEffect(() => {
    try { localStorage.setItem(STARRED_KEY, JSON.stringify(starredArr)); } catch { /* ignore */ }
  }, [starredArr]);
  useEffect(() => {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 40))); } catch { /* ignore */ }
  }, [history]);
  useEffect(() => {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  }, [settings]);

  // Live elapsed timer during active sandbox run
  useEffect(() => {
    if (!isBusy) return;
    jobStartRef.current = Date.now();
    setElapsedMs(0);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - jobStartRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [isBusy]);

  // Global Ctrl+K Command Palette shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Load problem catalog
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
          setTestcases(buildInitialTestcases(list[0]));
          setSelectedInputIdx(0);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) setProblemsError(err.message);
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

  const handleSelectProblem = useCallback(
    (id: string) => {
      setActiveProblemId(id);
      const next = problems.find((p) => p.id === id) ?? null;
      setTestcases(buildInitialTestcases(next));
      setSelectedInputIdx(0);
      setResult(null);
      setEvents([]);
      setCurrentStage(null);
      setSubmitError(null);
      setConsoleTab('testcase');
    },
    [problems],
  );

  const handlePrevProblem = () => {
    if (problems.length < 2) return;
    const idx = problems.findIndex((p) => p.id === activeProblemId);
    const nextIdx = (idx - 1 + problems.length) % problems.length;
    handleSelectProblem(problems[nextIdx].id);
  };

  const handleNextProblem = () => {
    if (problems.length < 2) return;
    const idx = problems.findIndex((p) => p.id === activeProblemId);
    handleSelectProblem(problems[(idx + 1) % problems.length].id);
  };

  const handleShuffleProblem = () => {
    if (problems.length < 2) return;
    const others = problems.filter((p) => p.id !== activeProblemId);
    const pick = others[Math.floor(Math.random() * others.length)];
    handleSelectProblem(pick.id);
    pushToast('Switched problem', 'info', pick.title);
  };

  const handleToggleStar = () => {
    if (!activeProblemId) return;
    setStarredArr((prev) =>
      prev.includes(activeProblemId)
        ? prev.filter((id) => id !== activeProblemId)
        : [...prev, activeProblemId],
    );
  };

  const handleCopyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast(`${label} copied`, 'success');
    } catch {
      pushToast('Clipboard unavailable', 'error');
    }
  };

  const handleReset = () => {
    if (!activeProblem) return;
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[draftKey];
      return next;
    });
    pushToast('Reset to starter code', 'info', `${activeProblem.title} (${language})`);
  };

  const executeJob = useCallback(
    async (
      mode: SubmissionMode,
      overrides?: { language?: Language; sourceCode?: string; customInput?: string; label?: string },
    ) => {
      if (isBusy || !activeProblem) return;
      cleanupStreams();

      const runLang = overrides?.language ?? language;
      const rawCode = overrides?.sourceCode ?? currentCode;
      const runCode = overrides?.label
        ? rawCode
        : wrapWithDriver(activeProblem.id, runLang, rawCode);
      const runStdin =
        overrides?.customInput ?? testcases[selectedInputIdx]?.input ?? '';

      setIsBusy(true);
      setActiveMode(mode);
      setSubmitError(null);
      setResult(null);
      setEvents([]);
      setCurrentStage('Queued');
      setJobId(null);
      setConsoleTab('result');
      if (maximizedPane === 'problem' || maximizedPane === 'editor') {
        setMaximizedPane('none');
      }

      const collected: StatusEvent[] = [];

      const handleEvent = (evt: StatusEvent) => {
        setCurrentStage(evt.stage);
        setEvents((prev) => {
          if (prev.some((e) => e.stage === evt.stage && e.timestamp === evt.timestamp)) {
            return prev;
          }
          const next = [...prev, evt];
          collected.splice(0, collected.length, ...next);
          return next;
        });

        if (evt.terminal) {
          cleanupStreams();
          setIsBusy(false);
          if (evt.result) {
            setResult(evt.result);
            const verdict = evt.result.verdict;

            if (mode === 'submit' && verdict === 'Accepted') {
              setSolvedArr((prev) =>
                prev.includes(activeProblem.id) ? prev : [...prev, activeProblem.id],
              );
              pushToast('Accepted!', 'success', `${evt.result.passed_count}/${evt.result.total_count} passed · ${evt.result.max_duration_ms}ms`);
            } else if (overrides?.label) {
              pushToast(`Defense Verified: ${verdict}`, verdict === 'Executed' ? 'info' : 'warning', overrides.label);
            } else if (verdict === 'Wrong Answer' || verdict === 'Compilation Error' || verdict === 'Runtime Error') {
              pushToast(verdict, 'error');
            } else if (verdict === 'Time Limit Exceeded' || verdict === 'Memory Limit Exceeded') {
              pushToast(verdict, 'warning');
            }

            if (mode === 'submit' && !overrides?.label) {
              setHistory((prev) => [
                {
                  job_id: evt.job_id,
                  problem_id: activeProblem.id,
                  problem_title: activeProblem.title,
                  language: runLang,
                  mode,
                  source_code: rawCode,
                  result: evt.result!,
                  events: [...collected],
                  created_at: new Date().toISOString(),
                },
                ...prev.slice(0, 39),
              ]);
            }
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
            // retry briefly
          }
        }, 700);
      };

      try {
        const resp = await submitCode({
          problem_id: mode === 'custom' ? undefined : activeProblem.id,
          mode,
          language: runLang,
          source_code: runCode,
          custom_input: mode === 'custom' ? runStdin : undefined,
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
        const msg = err instanceof Error ? err.message : 'Submission failed';
        setSubmitError(msg);
        setIsBusy(false);
        setCurrentStage(null);
        pushToast('Submission failed', 'error', msg);
      }
    },
    [activeProblem, cleanupStreams, currentCode, isBusy, language, maximizedPane, pushToast, selectedInputIdx, testcases],
  );

  const handleRunAttackPreset = useCallback(
    (preset: AttackPreset) => {
      if (!activeProblem) return;
      const targetKey = `${activeProblem.id}:${preset.language}`;
      setLanguage(preset.language);
      setDrafts((prev) => ({ ...prev, [targetKey]: preset.code }));
      const stdin = preset.stdin ?? '';
      if (preset.stdin) {
        setTestcases((prev) => {
          const next = [...prev, { id: `attack-${Date.now()}`, label: 'Attack stdin', input: stdin }];
          setSelectedInputIdx(next.length - 1);
          return next;
        });
      }
      pushToast(`Attack Lab: ${preset.label}`, 'warning', `Testing ${preset.defense}`);
      executeJob('custom', {
        language: preset.language,
        sourceCode: preset.code,
        customInput: stdin,
        label: preset.defense,
      });
    },
    [activeProblem, executeJob, pushToast],
  );

  const handleRunDefault = () => {
    const activeInput = testcases[selectedInputIdx];
    if (consoleTab === 'testcase' && activeInput && !activeInput.isSample) {
      executeJob('custom', { customInput: activeInput.input });
    } else {
      executeJob('run');
    }
  };

  // Drag splitters
  const startHorizontalDrag = () => {
    const onMove = (e: MouseEvent) => {
      const rect = mainRef.current?.getBoundingClientRect();
      if (!rect) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setLeftPct(Math.min(58, Math.max(24, pct)));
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

  const startVerticalDrag = () => {
    const onMove = (e: MouseEvent) => {
      const rect = rightRef.current?.getBoundingClientRect();
      if (!rect) return;
      const pct = ((e.clientY - rect.top) / rect.height) * 100;
      setEditorPct(Math.min(82, Math.max(26, pct)));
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
    setTestcases((prev) => {
      const existing = prev.findIndex((t) => t.input === input);
      if (existing >= 0) {
        setSelectedInputIdx(existing);
        return prev;
      }
      const next = [...prev, { id: `ex-${Date.now()}`, label: `Case ${prev.length + 1}`, input }];
      setSelectedInputIdx(next.length - 1);
      return next;
    });
    setConsoleTab('testcase');
    pushToast('Loaded into Testcase', 'info');
  };

  const handleAddTestcase = () => {
    setTestcases((prev) => {
      const next = [...prev, { id: `custom-${Date.now()}`, label: `Case ${prev.length + 1}`, input: '' }];
      setSelectedInputIdx(next.length - 1);
      return next;
    });
  };

  const handleRemoveTestcase = (id: string) => {
    setTestcases((prev) => {
      const next = prev.filter((t) => t.id !== id);
      setSelectedInputIdx((idx) => Math.max(0, Math.min(idx, next.length - 1)));
      return next;
    });
  };

  const handleRestoreCode = (entry: HistoryEntry) => {
    const targetKey = `${entry.problem_id}:${entry.language}`;
    setLanguage(entry.language);
    setDrafts((prev) => ({ ...prev, [targetKey]: entry.source_code }));
    pushToast('Code restored', 'success', `${entry.language} · ${entry.result.verdict}`);
  };

  const handleInspectHistory = (entry: HistoryEntry) => {
    setJobId(entry.job_id);
    setResult(entry.result);
    setEvents(entry.events);
    setCurrentStage('Completed');
    setSubmitError(null);
    setConsoleTab('result');
  };

  return (
    <div className="ide-canvas h-screen w-screen flex flex-col overflow-hidden text-slate-200">
      <Header
        problems={problems}
        activeProblem={activeProblem}
        solvedCount={solvedIds.size}
        health={health}
        healthError={healthError}
        isBusy={isBusy}
        activeMode={activeMode}
        elapsedMs={elapsedMs}
        isFocusMode={maximizedPane === 'editor'}
        snowfallEnabled={settings.snowfall}
        onOpenProblemDrawer={() => setDrawerOpen(true)}
        onPrevProblem={handlePrevProblem}
        onNextProblem={handleNextProblem}
        onShuffleProblem={handleShuffleProblem}
        onRun={handleRunDefault}
        onSubmit={() => executeJob('submit')}
        onRunAttackPreset={handleRunAttackPreset}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onOpenSettings={() => {
          setSettingsMode('settings');
          setSettingsOpen(true);
        }}
        onToggleFocusMode={() =>
          setMaximizedPane((p) => (p === 'editor' ? 'none' : 'editor'))
        }
        onToggleSnowfall={() =>
          setSettings((prev) => ({ ...prev, snowfall: !prev.snowfall }))
        }
      />

      {/* Floating Rounded 3-Pane Workspace with 8px Gutters */}
      <main ref={mainRef} className="flex-1 flex min-h-0 px-2 pb-2 overflow-hidden">
        {/* Left Pane: Problem Description / Editorial / Submissions */}
        {maximizedPane !== 'editor' && maximizedPane !== 'console' && (
          <div
            style={{ width: maximizedPane === 'problem' ? '100%' : `${leftPct}%` }}
            className="h-full min-w-0 shrink-0"
          >
            <ProblemPane
              problem={activeProblem}
              loading={problemsLoading}
              error={problemsError}
              history={history}
              isSolved={solvedIds.has(activeProblemId)}
              isStarred={starredIds.has(activeProblemId)}
              solvedCount={solvedIds.size}
              totalProblems={problems.length}
              isMaximized={maximizedPane === 'problem'}
              onToggleMaximize={() =>
                setMaximizedPane((p) => (p === 'problem' ? 'none' : 'problem'))
              }
              onToggleStar={handleToggleStar}
              onUseExampleInput={handleUseExampleInput}
              onCopyText={handleCopyText}
              onInspectHistory={handleInspectHistory}
              onRestoreCode={handleRestoreCode}
              onLoadSolution={(lang, code) => {
                if (!activeProblem) return;
                setLanguage(lang);
                setDrafts((prev) => ({ ...prev, [`${activeProblem.id}:${lang}`]: code }));
                pushToast('Solution loaded into editor', 'info', lang.toUpperCase());
              }}
              onCompareHistory={(entry) => setDiffEntry(entry)}
              onClearHistory={() => {
                setHistory([]);
                try { localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
                pushToast('Submissions cleared', 'info');
              }}
              onOpenShortcuts={() => {
                setSettingsMode('shortcuts');
                setSettingsOpen(true);
              }}
            />
          </div>
        )}

        {/* Horizontal Resize Gutter */}
        {maximizedPane === 'none' && (
          <div
            role="separator"
            aria-orientation="vertical"
            onMouseDown={startHorizontalDrag}
            className="splitter-v w-2 shrink-0 cursor-col-resize"
          />
        )}

        {/* Right Column: Monaco Editor (top) + Testcase/Result Console (bottom) */}
        {maximizedPane !== 'problem' && (
          <div ref={rightRef} className="flex-1 flex flex-col min-w-0 min-h-0">
            {maximizedPane !== 'console' && (
              <div
                style={{ height: maximizedPane === 'editor' ? '100%' : `${editorPct}%` }}
                className="min-h-0 shrink-0"
              >
                <EditorPane
                  language={language}
                  onSelectLanguage={setLanguage}
                  code={currentCode}
                  settings={settings}
                  savedState={hasDraft ? 'saved' : 'saved'}
                  isMaximized={maximizedPane === 'editor'}
                  onChange={(val) => setDrafts((prev) => ({ ...prev, [draftKey]: val }))}
                  onReset={handleReset}
                  onCopyCode={() => handleCopyText('Code', currentCode)}
                  onToggleMaximize={() =>
                    setMaximizedPane((p) => (p === 'editor' ? 'none' : 'editor'))
                  }
                  onRunShortcut={handleRunDefault}
                  onSubmitShortcut={() => executeJob('submit')}
                />
              </div>
            )}

            {maximizedPane === 'none' && (
              <div
                role="separator"
                aria-orientation="horizontal"
                onMouseDown={startVerticalDrag}
                className="splitter-h h-2 shrink-0 cursor-row-resize"
              />
            )}

            {maximizedPane !== 'editor' && (
              <div className="flex-1 min-h-0">
                <ConsolePane
                  activeTab={consoleTab}
                  onTabChange={setConsoleTab}
                  events={events}
                  currentStage={currentStage}
                  jobId={jobId}
                  result={result}
                  isBusy={isBusy}
                  elapsedMs={elapsedMs}
                  submitError={submitError}
                  testcases={testcases}
                  selectedInputIdx={selectedInputIdx}
                  onSelectInputIdx={setSelectedInputIdx}
                  onUpdateTestcase={(id, input) =>
                    setTestcases((prev) =>
                      prev.map((t) => (t.id === id ? { ...t, input } : t)),
                    )
                  }
                  onAddTestcase={handleAddTestcase}
                  onRemoveTestcase={handleRemoveTestcase}
                  onRunCustomCase={(stdin) => executeJob('custom', { customInput: stdin })}
                  onCopyText={handleCopyText}
                  onClearLogs={() => setEvents([])}
                  isMaximized={maximizedPane === 'console'}
                  onToggleMaximize={() =>
                    setMaximizedPane((p) => (p === 'console' ? 'none' : 'console'))
                  }
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Overlays & Power-User Modals */}
      <ProblemDrawer
        open={drawerOpen}
        problems={problems}
        activeProblemId={activeProblemId}
        solvedIds={solvedIds}
        starredIds={starredIds}
        onClose={() => setDrawerOpen(false)}
        onSelect={handleSelectProblem}
      />

      <CommandPalette
        open={paletteOpen}
        problems={problems}
        onClose={() => setPaletteOpen(false)}
        onSelectProblem={handleSelectProblem}
        onSelectLanguage={setLanguage}
        onRun={handleRunDefault}
        onSubmit={() => executeJob('submit')}
        onReset={handleReset}
        onOpenSettings={() => {
          setSettingsMode('settings');
          setSettingsOpen(true);
        }}
        onRunAttackPreset={handleRunAttackPreset}
      />

      <SettingsModal
        open={settingsOpen}
        mode={settingsMode}
        settings={settings}
        onChangeMode={setSettingsMode}
        onChangeSettings={setSettings}
        onClose={() => setSettingsOpen(false)}
      />

      <DiffModal
        entry={diffEntry}
        currentCode={currentCode}
        onRestore={handleRestoreCode}
        onClose={() => setDiffEntry(null)}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      <SnowfallOverlay enabled={settings.snowfall} />
    </div>
  );
}
