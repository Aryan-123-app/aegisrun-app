import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearUserSubmissions,
  fetchAuthProviders,
  fetchMe,
  fetchProblems,
  fetchSubmissionSnapshot,
  fetchUserStats,
  fetchUserSubmissions,
  fetchUserSync,
  openJobSocket,
  saveUserDraft,
  saveUserStar,
  submitCode,
} from './api';
import { ActivityModal } from './components/ActivityModal';
import { AuthModal } from './components/AuthModal';
import { CommandPalette } from './components/CommandPalette';
import { ConsolePane, ConsoleTab } from './components/ConsolePane';
import { ContactModal } from './components/ContactModal';
import { DiffModal } from './components/DiffModal';
import { EditorPane } from './components/EditorPane';
import { Header } from './components/Header';
import { ProblemDrawer } from './components/ProblemDrawer';
import { ProblemPane } from './components/ProblemPane';
import { SettingsModal } from './components/SettingsModal';
import { SnowfallOverlay } from './components/SnowfallOverlay';
import { ToastStack } from './components/ToastStack';
import { STARTER_TEMPLATES, wrapWithDriver } from './data/solutions';
import { computeLocalStats } from './utils/stats';
import {
  AuthProviders,
  CustomTestcase,
  EditorSettings,
  HistoryEntry,
  JudgeResult,
  Language,
  Problem,
  StatusEvent,
  SubmissionMode,
  ToastMessage,
  User,
  UserStats,
} from './types';

const DRAFT_KEY = 'aegisrun.drafts.v2';
const SOLVED_KEY = 'aegisrun.solved.v1';
const STARRED_KEY = 'aegisrun.starred.v1';
const HISTORY_KEY = 'aegisrun.history.v2';
const SETTINGS_KEY = 'aegisrun.settings.v1';
const TOKEN_KEY = 'aegisrun.token.v1';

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

  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('testcase');
  const [testcases, setTestcases] = useState<CustomTestcase[]>([
    { id: 'custom-1', label: 'Case 1', input: '' },
  ]);
  const [selectedInputIdx, setSelectedInputIdx] = useState(0);

  const [isBusy, setIsBusy] = useState(false);
  const [activeMode, setActiveMode] = useState<SubmissionMode | null>(null);
  const [result, setResult] = useState<JudgeResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Overlays & layout state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMode, setSettingsMode] = useState<'settings' | 'shortcuts'>('settings');
  const [diffEntry, setDiffEntry] = useState<HistoryEntry | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [serverStats, setServerStats] = useState<UserStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [token, setToken] = useState<string | null>(() => {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  });
  const [user, setUser] = useState<User | null>(null);
  const [authProviders, setAuthProviders] = useState<AuthProviders>({
    database: false,
    github: false,
    google: false,
  });
  const draftSyncTimerRef = useRef<number | null>(null);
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
  const localStats = useMemo(
    () => computeLocalStats(problems, solvedIds, history),
    [problems, solvedIds, history],
  );
  const activeStats = user && serverStats ? serverStats : localStats;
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
    fetchAuthProviders().then(setAuthProviders).catch(() => {});

    // Handle GitHub OAuth redirect (?token=... or ?auth_error=...)
    const params = new URLSearchParams(window.location.search);
    const oauthToken = params.get('token');
    const authErr = params.get('auth_error');
    if (oauthToken) {
      setToken(oauthToken);
      try { localStorage.setItem(TOKEN_KEY, oauthToken); } catch { /* ignore */ }
      window.history.replaceState({}, '', window.location.pathname);
    } else if (authErr) {
      pushToast('GitHub sign-in failed', 'error', authErr);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [pushToast]);

  const refreshStats = useCallback(async (authToken?: string | null) => {
    const activeToken = authToken ?? token;
    if (!activeToken) {
      setServerStats(null);
      return;
    }
    setStatsLoading(true);
    try {
      const next = await fetchUserStats(activeToken);
      setServerStats(next);
    } catch {
      // keep previous or local stats
    } finally {
      setStatsLoading(false);
    }
  }, [token]);

  // Hydrate user profile, synced badges/stars/drafts, stats, and submit-only history when signed in.
  useEffect(() => {
    if (!token) {
      setUser(null);
      setServerStats(null);
      return;
    }
    let cancelled = false;
    Promise.all([
      fetchMe(token),
      fetchUserSync(token),
      fetchUserSubmissions(token),
      fetchUserStats(token).catch(() => null),
    ])
      .then(([me, syncState, subs, stats]) => {
        if (cancelled) return;
        setUser(me);
        if (syncState.solved.length > 0) {
          setSolvedArr((prev) => Array.from(new Set([...prev, ...syncState.solved])));
        }
        if (syncState.starred.length > 0) {
          setStarredArr((prev) => Array.from(new Set([...prev, ...syncState.starred])));
        }
        if (Object.keys(syncState.drafts).length > 0) {
          setDrafts((prev) => ({ ...prev, ...syncState.drafts }));
        }
        setHistory(subs);
        if (stats) setServerStats(stats);
      })
      .catch(() => {
        if (cancelled) return;
        setToken(null);
        setUser(null);
        try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleAuthSuccess = useCallback(
    (newToken: string, newUser: User) => {
      setToken(newToken);
      setUser(newUser);
      try { localStorage.setItem(TOKEN_KEY, newToken); } catch { /* ignore */ }
      pushToast(`Welcome, ${newUser.username}!`, 'success', 'Progress will sync across devices');
    },
    [pushToast],
  );

  const handleLogout = useCallback(() => {
    setToken(null);
    setUser(null);
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
    pushToast('Signed out', 'info');
  }, [pushToast]);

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

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      pushToast('Fullscreen unavailable', 'warning');
    }
  }, [pushToast]);

  // Sync fullscreen icon state when user exits with Esc or browser controls.
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Global keyboard shortcuts: Ctrl+K (palette), Ctrl+Shift+F (fullscreen)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleToggleFullscreen]);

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

  const handleSelectProblem = useCallback(
    (id: string) => {
      setActiveProblemId(id);
      const next = problems.find((p) => p.id === id) ?? null;
      setTestcases(buildInitialTestcases(next));
      setSelectedInputIdx(0);
      setResult(null);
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
    const nextStarred = !starredArr.includes(activeProblemId);
    setStarredArr((prev) =>
      nextStarred ? [...prev, activeProblemId] : prev.filter((id) => id !== activeProblemId),
    );
    if (token) {
      saveUserStar(token, activeProblemId, nextStarred).catch(() => {});
    }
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
      setConsoleTab('result');
      if (maximizedPane === 'problem' || maximizedPane === 'editor') {
        setMaximizedPane('none');
      }

      const collected: StatusEvent[] = [];

      const handleEvent = (evt: StatusEvent) => {
        collected.push(evt);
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
              // Refresh persisted stats shortly after submission so DB write completes first.
              if (token) {
                window.setTimeout(() => {
                  refreshStats(token);
                }, 400);
              }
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
        const resp = await submitCode(
          {
            problem_id: mode === 'custom' ? undefined : activeProblem.id,
            mode,
            language: runLang,
            source_code: runCode,
            custom_input: mode === 'custom' ? runStdin : undefined,
          },
          token,
        );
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
        pushToast('Submission failed', 'error', msg);
      }
    },
    [activeProblem, cleanupStreams, currentCode, isBusy, language, maximizedPane, pushToast, refreshStats, selectedInputIdx, testcases, token],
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
    setResult(entry.result);
    setSubmitError(null);
    setConsoleTab('result');
  };

  return (
    <div className="ide-canvas h-screen w-screen flex flex-col overflow-hidden text-ivory-muted">
      <Header
        problems={problems}
        activeProblem={activeProblem}
        solvedCount={solvedIds.size}
        points={activeStats.total_points}
        streak={activeStats.current_streak}
        isBusy={isBusy}
        activeMode={activeMode}
        elapsedMs={elapsedMs}
        isFullscreen={isFullscreen}
        snowfallEnabled={settings.snowfall}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenActivity={() => {
          setActivityOpen(true);
          if (token) refreshStats(token);
        }}
        onLogout={handleLogout}
        onOpenProblemDrawer={() => setDrawerOpen(true)}
        onPrevProblem={handlePrevProblem}
        onNextProblem={handleNextProblem}
        onShuffleProblem={handleShuffleProblem}
        onRun={handleRunDefault}
        onSubmit={() => executeJob('submit')}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onOpenSettings={() => {
          setSettingsMode('settings');
          setSettingsOpen(true);
        }}
        onToggleFullscreen={handleToggleFullscreen}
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
                if (token) clearUserSubmissions(token).catch(() => {});
                pushToast('Submissions cleared', 'info');
              }}
              onOpenContact={() => setContactOpen(true)}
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
                  onChange={(val) => {
                    setDrafts((prev) => ({ ...prev, [draftKey]: val }));
                    if (token && activeProblemId) {
                      if (draftSyncTimerRef.current !== null) {
                        window.clearTimeout(draftSyncTimerRef.current);
                      }
                      const pid = activeProblemId;
                      const lang = language;
                      draftSyncTimerRef.current = window.setTimeout(() => {
                        saveUserDraft(token, pid, lang, val).catch(() => {});
                      }, 800);
                    }
                  }}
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
        onOpenActivity={() => {
          setActivityOpen(true);
          if (token) refreshStats(token);
        }}
        onOpenContact={() => setContactOpen(true)}
        onToggleFullscreen={handleToggleFullscreen}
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

      <AuthModal
        open={authOpen}
        providers={authProviders}
        onSuccess={handleAuthSuccess}
        onClose={() => setAuthOpen(false)}
      />

      <ContactModal
        open={contactOpen}
        user={user}
        onSent={(msg) => pushToast('Message sent', 'success', msg)}
        onClose={() => setContactOpen(false)}
      />

      <ActivityModal
        open={activityOpen}
        stats={activeStats}
        user={user}
        loading={statsLoading}
        onRefresh={() => refreshStats(token)}
        onOpenAuth={() => setAuthOpen(true)}
        onClose={() => setActivityOpen(false)}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      <SnowfallOverlay enabled={settings.snowfall} />
    </div>
  );
}
