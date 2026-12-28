import {
  AuthProviders,
  HealthResponse,
  HistoryEntry,
  Language,
  Problem,
  StatusEvent,
  SubmissionMode,
  SubmitResponse,
  User,
  UserStats,
  UserSyncState,
} from './types';

export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || '';

function authHeaders(token?: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/api/health`);
  if (!res.ok) {
    throw new Error(`Health check failed (${res.status})`);
  }
  return res.json();
}

export async function fetchProblems(): Promise<Problem[]> {
  const res = await fetch(`${API_BASE}/api/problems`);
  if (!res.ok) {
    throw new Error(`Failed to load problems (${res.status})`);
  }
  const data = (await res.json()) as { problems: Problem[] };
  return data.problems ?? [];
}

export async function submitCode(
  payload: {
    problem_id?: string;
    mode: SubmissionMode;
    language: Language;
    source_code: string;
    custom_input?: string;
  },
  token?: string | null,
): Promise<SubmitResponse> {
  const res = await fetch(`${API_BASE}/api/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Submit failed (${res.status})`);
  }
  return data as SubmitResponse;
}

// --- Auth & Cross-Device Sync API ---

export async function fetchAuthProviders(): Promise<AuthProviders> {
  const res = await fetch(`${API_BASE}/api/auth/providers`);
  if (!res.ok) return { database: false, github: false, google: false };
  return res.json();
}

export async function registerUser(payload: {
  email: string;
  username: string;
  password: string;
}): Promise<{ token: string; user: User }> {
  const res = await fetch(`${API_BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Registration failed');
  return data;
}

export async function loginUser(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: User }> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Login failed');
  return data;
}

export async function fetchMe(token: string): Promise<User> {
  const res = await fetch(`${API_BASE}/api/auth/me`, { headers: authHeaders(token) });
  if (!res.ok) throw new Error('Session expired');
  const data = (await res.json()) as { user: User };
  return data.user;
}

export async function fetchUserSync(token: string): Promise<UserSyncState> {
  const res = await fetch(`${API_BASE}/api/user/state`, { headers: authHeaders(token) });
  if (!res.ok) throw new Error('Failed to load user state');
  return res.json();
}

export async function fetchUserStats(token: string): Promise<UserStats> {
  const res = await fetch(`${API_BASE}/api/user/stats`, { headers: authHeaders(token) });
  if (!res.ok) throw new Error('Failed to load user stats');
  return res.json();
}

export async function saveUserStar(token: string, problemId: string, starred: boolean): Promise<void> {
  await fetch(`${API_BASE}/api/user/star/${encodeURIComponent(problemId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ starred }),
  });
}

export async function saveUserDraft(
  token: string,
  problemId: string,
  language: Language,
  code: string,
): Promise<void> {
  await fetch(`${API_BASE}/api/user/draft/${encodeURIComponent(problemId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ language, code }),
  });
}

export async function fetchUserSubmissions(token: string): Promise<HistoryEntry[]> {
  const res = await fetch(`${API_BASE}/api/user/submissions`, { headers: authHeaders(token) });
  if (!res.ok) return [];
  const data = (await res.json()) as { submissions: Omit<HistoryEntry, 'events'>[] };
  return (data.submissions ?? []).map((s) => ({ ...s, events: [] }));
}

export async function clearUserSubmissions(token: string): Promise<void> {
  await fetch(`${API_BASE}/api/user/submissions`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const res = await fetch(`${API_BASE}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to send reset code');
  return data;
}

export async function resetPassword(payload: {
  email: string;
  code: string;
  new_password: string;
}): Promise<{ message: string }> {
  const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to reset password');
  return data;
}

export async function sendContactMessage(payload: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<{ message: string }> {
  const res = await fetch(`${API_BASE}/api/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to send message');
  return data;
}

export async function fetchSubmissionSnapshot(jobId: string): Promise<StatusEvent | null> {
  const res = await fetch(`${API_BASE}/api/submissions/${encodeURIComponent(jobId)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to fetch job (${res.status})`);
  return res.json();
}

export function openJobSocket(
  wsPath: string,
  callbacks: {
    onEvent: (evt: StatusEvent) => void;
    onError?: () => void;
    onClose?: () => void;
  },
): WebSocket {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = API_BASE
    ? `${API_BASE.replace(/^http/, 'ws')}${wsPath}`
    : `${protocol}//${window.location.host}${wsPath}`;

  const ws = new WebSocket(url);

  ws.onmessage = (msg) => {
    try {
      const evt = JSON.parse(msg.data as string) as StatusEvent;
      callbacks.onEvent(evt);
    } catch {
      // ignore malformed frames
    }
  };
  ws.onerror = () => callbacks.onError?.();
  ws.onclose = () => callbacks.onClose?.();

  return ws;
}

export function formatMB(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

