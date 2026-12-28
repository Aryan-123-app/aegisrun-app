export type Language = 'python' | 'cpp' | 'java' | 'go';

export type SubmissionMode = 'run' | 'submit' | 'custom';

export type Verdict =
  | 'Pending'
  | 'Executed'
  | 'Accepted'
  | 'Wrong Answer'
  | 'Time Limit Exceeded'
  | 'Memory Limit Exceeded'
  | 'Compilation Error'
  | 'Runtime Error'
  | 'Internal Error';

export interface ProblemExample {
  input: string;
  output: string;
  explanation?: string;
}

export interface TestCase {
  id: number;
  input: string;
  expected_output: string;
  hidden?: boolean;
}

export interface Problem {
  id: string;
  title: string;
  difficulty: 'Easy' | 'Medium' | 'Hard' | string;
  description: string;
  constraints?: string[];
  examples?: ProblemExample[];
  starter_code: Record<Language, string>;
  test_cases?: TestCase[];
}

export interface TestCaseResult {
  test_case_id: number;
  verdict: Verdict;
  passed: boolean;
  hidden?: boolean;
  stdout?: string;
  stderr?: string;
  expected_output?: string;
  exit_code: number;
  duration_ms: number;
  memory_bytes: number;
}

export interface JudgeResult {
  submission_id?: string;
  language: Language;
  verdict: Verdict;
  passed_count: number;
  total_count: number;
  max_duration_ms: number;
  total_duration_ms: number;
  compile_duration_ms?: number;
  peak_memory_bytes: number;
  compile_output?: string;
  error_message?: string;
  test_results?: TestCaseResult[];
}

export interface StatusEvent {
  job_id: string;
  stage: string;
  message?: string;
  terminal?: boolean;
  timestamp: string;
  result?: JudgeResult;
}

export interface SubmitResponse {
  job_id: string;
  status: string;
  mode: SubmissionMode;
  language: Language;
  ws_url: string;
  created_at: string;
}

export interface HealthResponse {
  status: 'ok' | 'degraded' | string;
  redis: string;
  queue_depth: number;
  timestamp: string;
}

export interface HistoryEntry {
  job_id: string;
  problem_id: string;
  problem_title: string;
  language: Language;
  mode: SubmissionMode;
  source_code: string;
  result: JudgeResult;
  events: StatusEvent[];
  created_at: string;
}

export interface CustomTestcase {
  id: string;
  label: string;
  input: string;
  expected?: string;
  isSample?: boolean;
}

export interface EditorSettings {
  fontSize: number;
  tabSize: number;
  wordWrap: 'off' | 'on';
  minimap: boolean;
  lineNumbers: 'on' | 'off';
  fontLigatures: boolean;
  snowfall: boolean;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export interface User {
  id: string;
  email: string;
  username: string;
  avatar_url?: string;
  created_at: string;
}

export interface AuthProviders {
  database: boolean;
  github: boolean;
  google: boolean;
  email?: boolean;
}

export interface UserSyncState {
  solved: string[];
  starred: string[];
  drafts: Record<string, string>;
}

export interface DifficultyCounts {
  easy: number;
  medium: number;
  hard: number;
  total: number;
}

export interface DailyActivity {
  date: string; // YYYY-MM-DD (UTC)
  count: number;
  accepted: number;
}

export interface UserStats {
  total_points: number;
  solved_points: number;
  activity_points: number;
  total_submissions: number;
  accepted_submissions: number;
  total_active_days: number;
  current_streak: number;
  max_streak: number;
  solved_by_difficulty: DifficultyCounts;
  total_by_difficulty: DifficultyCounts;
  daily_counts: DailyActivity[];
  submissions_past_year: number;
}

export interface LanguageMeta {
  id: Language;
  label: string;
  version: string;
  filename: string;
  monacoId: string;
  image: string;
  dotColor: string;
}

export const LANGUAGES: LanguageMeta[] = [
  { id: 'python', label: 'Python', version: '3.11', filename: 'solution.py', monacoId: 'python', image: 'python:3.11-alpine', dotColor: 'bg-sky-400' },
  { id: 'cpp', label: 'C++', version: '17', filename: 'solution.cpp', monacoId: 'cpp', image: 'gcc:13-bookworm', dotColor: 'bg-indigo-400' },
  { id: 'java', label: 'Java', version: '17', filename: 'Main.java', monacoId: 'java', image: 'eclipse-temurin:17-alpine', dotColor: 'bg-amber-400' },
  { id: 'go', label: 'Go', version: '1.22', filename: 'solution.go', monacoId: 'go', image: 'aegisrun-go:1.22-alpine', dotColor: 'bg-cyan-400' },
];
