import { useEffect } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import { GitCompare, RotateCcw, X } from 'lucide-react';
import { HistoryEntry, LANGUAGES } from '../types';
import { getVerdictMeta } from './verdictStyle';

interface DiffModalProps {
  entry: HistoryEntry | null;
  currentCode: string;
  onRestore: (entry: HistoryEntry) => void;
  onClose: () => void;
}

export function DiffModal({ entry, currentCode, onRestore, onClose }: DiffModalProps) {
  useEffect(() => {
    if (!entry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entry, onClose]);

  if (!entry) return null;
  const meta = LANGUAGES.find((l) => l.id === entry.language) ?? LANGUAGES[0];
  const verdictMeta = getVerdictMeta(entry.result.verdict);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-5">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-5xl h-[75vh] rounded-xl border border-obsidian-700 bg-obsidian-875 shadow-2xl flex flex-col overflow-hidden animate-fade-up">
        <div className="px-4 py-3 border-b border-obsidian-700/80 bg-obsidian-800/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <GitCompare className="w-4 h-4 text-amber-400" />
            <span className="text-sm font-semibold text-white">
              Compare Submission vs Current Editor
            </span>
            <span className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full border ${verdictMeta.badge}`}>
              {entry.result.verdict}
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              Left: Submitted ({entry.language}) · Right: Current Editor
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onRestore(entry);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Submitted Code
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-obsidian-750 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0">
          <DiffEditor
            height="100%"
            theme="aegis-obsidian"
            language={meta.monacoId}
            original={entry.source_code}
            modified={currentCode}
            options={{
              readOnly: true,
              minimap: { enabled: false },
              renderSideBySide: true,
              fontSize: 13,
              automaticLayout: true,
              scrollBeyondLastLine: false,
            }}
          />
        </div>
      </div>
    </div>
  );
}

