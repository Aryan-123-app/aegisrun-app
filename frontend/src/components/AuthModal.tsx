import { FormEvent, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Github,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Shield,
  User as UserIcon,
  X,
} from 'lucide-react';
import { API_BASE, loginUser, registerUser, requestPasswordReset, resetPassword } from '../api';
import { AuthProviders, User } from '../types';

interface AuthModalProps {
  open: boolean;
  providers: AuthProviders;
  onSuccess: (token: string, user: User) => void;
  onClose: () => void;
}

export function AuthModal({ open, providers, onSuccess, onClose }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        const resp = await requestPasswordReset(email);
        setNotice(resp.message);
        setMode('reset');
        return;
      }
      if (mode === 'reset') {
        const resp = await resetPassword({ email, code: resetCode, new_password: password });
        setNotice(resp.message);
        setPassword('');
        setResetCode('');
        setMode('login');
        return;
      }
      const resp =
        mode === 'login'
          ? await loginUser({ email, password })
          : await registerUser({ email, username, password });
      onSuccess(resp.token, resp.user);
      setEmail('');
      setUsername('');
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const title =
    mode === 'login'
      ? 'Sign in to AegisRun'
      : mode === 'register'
        ? 'Create your account'
        : 'Reset your password';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-2xl border border-obsidian-700 bg-obsidian-875 shadow-2xl overflow-hidden animate-fade-up">
        <div className="px-5 pt-5 pb-4 flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500/25 to-emerald-500/20 border border-cyan-400/35 flex items-center justify-center">
              <Shield className="w-4 h-4 text-cyan-300" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">{title}</h2>
              <p className="text-[11px] text-slate-400">
                {mode === 'forgot' || mode === 'reset'
                  ? 'We will email you a 6-digit verification code'
                  : 'Sync solved badges, drafts & submissions'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-obsidian-750 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-4">
          {(mode === 'login' || mode === 'register') ? (
            <div className="grid grid-cols-2 p-0.5 rounded-lg bg-obsidian-900 border border-obsidian-700/80">
              {(['login', 'register'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setError(null);
                    setNotice(null);
                  }}
                  className={`py-1.5 rounded-md text-xs font-medium transition ${
                    mode === m ? 'bg-obsidian-750 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m === 'login' ? 'Sign In' : 'Register'}
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setNotice(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Sign In
            </button>
          )}

          {!providers.database && (
            <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-200">
              Account sync requires <code className="font-mono">DATABASE_URL</code> on the server.
            </div>
          )}

          {notice && (
            <div className="p-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-[11.5px] text-emerald-200">
              {notice}
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-[11.5px] text-rose-200">
              {error}
            </div>
          )}

          {(mode === 'login' || mode === 'register') && (providers.google || providers.github) && (
            <>
              <div className="space-y-2">
                {providers.google && (
                  <a
                    href={`${API_BASE}/api/auth/google`}
                    className="w-full h-9 rounded-lg bg-white hover:bg-slate-100 text-slate-900 border border-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-2 transition"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                    Continue with Google
                  </a>
                )}

                {providers.github && (
                  <a
                    href={`${API_BASE}/api/auth/github`}
                    className="w-full h-9 rounded-lg bg-obsidian-800 hover:bg-obsidian-750 border border-obsidian-700 text-xs font-medium text-white inline-flex items-center justify-center gap-2 transition"
                  >
                    <Github className="w-4 h-4" />
                    Continue with GitHub
                  </a>
                )}
              </div>

              <div className="flex items-center gap-2 text-[10.5px] text-slate-500 uppercase tracking-wider">
                <span className="flex-1 h-px bg-obsidian-700/80" />
                or
                <span className="flex-1 h-px bg-obsidian-700/80" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="relative">
              <Mail className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
              />
            </div>

            {mode === 'register' && (
              <div className="relative">
                <UserIcon className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={32}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
                />
              </div>
            )}

            {mode === 'reset' && (
              <div className="relative">
                <KeyRound className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit code from email"
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-xs font-mono tracking-widest text-slate-100 placeholder:text-slate-500 placeholder:tracking-normal focus:outline-none focus:border-cyan-500/60"
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'reset' ? 'New password (min 6 chars)' : 'Password (min 6 chars)'}
                  className="w-full h-9 pl-9 pr-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
                />
              </div>
            )}

            {mode === 'login' && providers.email && (
              <div className="text-right">
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError(null);
                    setNotice(null);
                  }}
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 transition"
                >
                  Forgot password?
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !providers.database}
              className="w-full h-9 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : mode === 'forgot'
                    ? 'Send Reset Code'
                    : 'Update Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
