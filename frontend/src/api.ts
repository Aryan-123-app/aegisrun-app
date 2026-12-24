import { HealthResponse, Language, Problem, StatusEvent, SubmissionMode, SubmitResponse } from './types';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || '';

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

export async function submitCode(payload: {
  problem_id?: string;
  mode: SubmissionMode;
  language: Language;
  source_code: string;
  custom_input?: string;
}): Promise<SubmitResponse> {
  const res = await fetch(`${API_BASE}/api/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Submit failed (${res.status})`);
  }
  return data as SubmitResponse;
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

