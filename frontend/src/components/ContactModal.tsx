import { FormEvent, useEffect, useState } from 'react';
import { Loader2, Mail, Send, X } from 'lucide-react';
import { sendContactMessage } from '../api';
import { User } from '../types';

interface ContactModalProps {
  open: boolean;
  user: User | null;
  onSent: (msg: string) => void;
  onClose: () => void;
}

export function ContactModal({ open, user, onSent, onClose }: ContactModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (user) {
      setName((n) => n || user.username);
      setEmail((e) => e || user.email);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, user, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSending(true);
    try {
      const resp = await sendContactMessage({ name, email, subject, message });
      setSubject('');
      setMessage('');
      onSent(resp.message);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-2xl border border-obsidian-700 bg-obsidian-875 shadow-2xl overflow-hidden animate-fade-up">
        <div className="px-5 py-4 border-b border-obsidian-700/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
              <Mail className="w-4 h-4 text-cyan-300" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Contact &amp; Feedback</h2>
              <p className="text-[11px] text-slate-400">
                Report a bug, suggest a problem, or reach out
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

        <form onSubmit={handleSubmit} className="p-5 space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-200">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              className="h-9 px-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
            />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Your email"
              className="h-9 px-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
            />
          </div>

          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject (optional)"
            className="w-full h-9 px-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
          />

          <textarea
            required
            minLength={5}
            maxLength={5000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write your message..."
            className="w-full h-28 p-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60 resize-none"
          />

          <button
            type="submit"
            disabled={sending}
            className="w-full h-9 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 font-semibold text-white inline-flex items-center justify-center gap-1.5 transition"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Send Message
          </button>
        </form>
      </div>
    </div>
  );
}

