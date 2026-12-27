import { FormEvent, useEffect, useState } from 'react';
import { Github, Loader2, Lock, Mail, Shield, User as UserIcon, X } from 'lucide-react';
import { API_BASE, loginUser, registerUser } from '../api';
import { AuthProviders, User } from '../types';

interface AuthModalProps {
  open: boolean;
  providers: AuthProviders;
  onSuccess: (token: string, user: User) => void;
  onClose: () => void;
}

export function AuthModal({ open, providers, onSuccess, onClose }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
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
    setSubmitting(true);
    try {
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
              <h2 className="text-sm font-semibold text-white">
                {mode === 'login' ? 'Sign in to AegisRun' : 'Create your account'}
              </h2>
              <p className="text-[11px] text-slate-400">
                Sync solved badges, drafts &amp; submissions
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
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 p-0.5 rounded-lg bg-obsidian-900 border border-obsidian-700/80">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={`py-1.5 rounded-md text-xs font-medium transition ${
                  mode === m ? 'bg-obsidian-750 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m === 'login' ? 'Sign In' : 'Register'}
              </button>
            ))}
          </div>

          {!providers.database && (
            <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-200">
              Account sync requires <code className="font-mono">DATABASE_URL</code> on the server.
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-[11.5px] text-rose-200">
              {error}
            </div>
          )}

          {providers.github && (
            <>
              <a
                href={`${API_BASE}/api/auth/github`}
                className="w-full h-9 rounded-lg bg-obsidian-800 hover:bg-obsidian-750 border border-obsidian-700 text-xs font-medium text-white inline-flex items-center justify-center gap-2 transition"
              >
                <Github className="w-4 h-4" />
                Continue with GitHub
              </a>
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

            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min 6 chars)"
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !providers.database}
              className="w-full h-9 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

