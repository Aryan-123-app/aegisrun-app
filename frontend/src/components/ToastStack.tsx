import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { ToastMessage } from '../types';

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-xs w-full pointer-events-none">
      {toasts.map((t) => {
        const Icon =
          t.tone === 'success'
            ? CheckCircle2
            : t.tone === 'warning'
              ? AlertTriangle
              : t.tone === 'error'
                ? XCircle
                : Info;
        const border =
          t.tone === 'success'
            ? 'border-emerald-500/40 bg-obsidian-850/95'
            : t.tone === 'warning'
              ? 'border-amber-500/40 bg-obsidian-850/95'
              : t.tone === 'error'
                ? 'border-rose-500/40 bg-obsidian-850/95'
                : 'border-acid/35 bg-obsidian-850/95';
        const iconColor =
          t.tone === 'success'
            ? 'text-acid'
            : t.tone === 'warning'
              ? 'text-amber-400'
              : t.tone === 'error'
                ? 'text-rose-400'
                : 'text-acid';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-lg border ${border} shadow-xl px-3 py-2.5 flex items-start gap-2.5 animate-fade-up backdrop-blur-sm`}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-ivory">{t.title}</div>
              {t.description && (
                <div className="text-[11px] text-sage-light mt-0.5 truncate">{t.description}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-sage hover:text-ivory-muted transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

