import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CloudUpload,
  Code2,
  Mail,
  Maximize,
  Play,
  RotateCcw,
  Search,
  Settings,
  Trophy,
} from 'lucide-react';
import { LANGUAGES, Language, Problem } from '../types';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: 'run' | 'submit' | 'reset' | 'settings' | 'problem' | 'lang' | 'fullscreen' | 'contact' | 'activity';
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  problems: Problem[];
  onClose: () => void;
  onSelectProblem: (id: string) => void;
  onSelectLanguage: (lang: Language) => void;
  onRun: () => void;
  onSubmit: () => void;
  onReset: () => void;
  onOpenSettings: () => void;
  onOpenContact: () => void;
  onOpenActivity: () => void;
  onToggleFullscreen: () => void;
}

export function CommandPalette({
  open,
  problems,
  onClose,
  onSelectProblem,
  onSelectLanguage,
  onRun,
  onSubmit,
  onReset,
  onOpenSettings,
  onOpenContact,
  onOpenActivity,
  onToggleFullscreen,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const items = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      { id: 'act-run', group: 'Actions', label: 'Run Sample / Custom Testcase', hint: 'Ctrl+Enter', icon: 'run', action: onRun },
      { id: 'act-submit', group: 'Actions', label: 'Submit Solution', hint: 'Ctrl+Shift+Enter', icon: 'submit', action: onSubmit },
      { id: 'act-fullscreen', group: 'Actions', label: 'Toggle Fullscreen View', hint: 'Ctrl+Shift+F', icon: 'fullscreen', action: onToggleFullscreen },
      { id: 'act-reset', group: 'Actions', label: 'Reset Code to Starter Template', icon: 'reset', action: onReset },
      { id: 'act-settings', group: 'Actions', label: 'Open Editor Settings', icon: 'settings', action: onOpenSettings },
      { id: 'act-activity', group: 'Actions', label: 'View Activity & Points', icon: 'activity', action: onOpenActivity },
      { id: 'act-contact', group: 'Actions', label: 'Send Feedback / Contact', icon: 'contact', action: onOpenContact },
    ];
    const langItems: CommandItem[] = LANGUAGES.map((l) => ({
      id: `lang-${l.id}`,
      group: 'Languages',
      label: `Switch to ${l.label} ${l.version}`,
      icon: 'lang',
      action: () => onSelectLanguage(l.id),
    }));
    const problemItems: CommandItem[] = problems.map((p) => ({
      id: `prob-${p.id}`,
      group: 'Problems',
      label: p.title,
      hint: p.difficulty,
      icon: 'problem',
      action: () => onSelectProblem(p.id),
    }));
    return [...base, ...langItems, ...problemItems];
  }, [problems, onRun, onSubmit, onToggleFullscreen, onReset, onOpenSettings, onOpenActivity, onOpenContact, onSelectLanguage, onSelectProblem]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q) ||
        (i.hint?.toLowerCase().includes(q) ?? false),
    );
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((idx) => (filtered.length ? (idx + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((idx) =>
          filtered.length ? (idx - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === 'Enter' && filtered[activeIdx]) {
        e.preventDefault();
        filtered[activeIdx].action();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  const renderIcon = (icon: CommandItem['icon']) => {
    switch (icon) {
      case 'run':
        return <Play className="w-3.5 h-3.5 text-cyan-400" />;
      case 'submit':
        return <CloudUpload className="w-3.5 h-3.5 text-emerald-400" />;
      case 'fullscreen':
        return <Maximize className="w-3.5 h-3.5 text-sky-400" />;
      case 'reset':
        return <RotateCcw className="w-3.5 h-3.5 text-slate-400" />;
      case 'settings':
        return <Settings className="w-3.5 h-3.5 text-slate-400" />;
      case 'activity':
        return <Trophy className="w-3.5 h-3.5 text-amber-400" />;
      case 'contact':
        return <Mail className="w-3.5 h-3.5 text-indigo-400" />;
      case 'lang':
        return <Code2 className="w-3.5 h-3.5 text-sky-400" />;
      case 'problem':
      default:
        return <BookOpen className="w-3.5 h-3.5 text-slate-300" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-lg rounded-xl border border-obsidian-700 bg-obsidian-850 shadow-2xl overflow-hidden animate-fade-up">
        <div className="px-3.5 py-2.5 border-b border-obsidian-700 flex items-center gap-2.5">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Jump to problem, language, or action..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-obsidian-900 border border-obsidian-700 text-slate-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No matching commands.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  item.action();
                  onClose();
                }}
                className={`w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 transition ${
                  idx === activeIdx ? 'bg-obsidian-750 text-white' : 'text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {renderIcon(item.icon)}
                  <span className="text-xs font-medium truncate">{item.label}</span>
                  <span className="text-[10px] text-slate-500 font-mono">{item.group}</span>
                </div>
                {item.hint && (
                  <span className="text-[10.5px] font-mono text-slate-400 shrink-0">
                    {item.hint}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
