import { useEffect, useState } from 'react';
import { CheckCircle2, Search, Star, X } from 'lucide-react';
import { PROBLEM_EXTRAS } from '../data/presets';
import { Problem } from '../types';
import { getDifficultyBadge } from './verdictStyle';

interface ProblemDrawerProps {
  open: boolean;
  problems: Problem[];
  activeProblemId: string;
  solvedIds: Set<string>;
  starredIds: Set<string>;
  onClose: () => void;
  onSelect: (id: string) => void;
}

export function ProblemDrawer({
  open,
  problems,
  activeProblemId,
  solvedIds,
  starredIds,
  onClose,
  onSelect,
}: ProblemDrawerProps) {
  const [query, setQuery] = useState('');
  const [diffFilter, setDiffFilter] = useState<'ALL' | 'Easy' | 'Medium' | 'Hard'>('ALL');
  const [onlyStarred, setOnlyStarred] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const filtered = problems.filter((p) => {
    if (diffFilter !== 'ALL' && p.difficulty !== diffFilter) return false;
    if (onlyStarred && !starredIds.has(p.id)) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      const extra = PROBLEM_EXTRAS[p.id];
      const matchTopics = extra?.topics.some((t) => t.toLowerCase().includes(q));
      return p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) || matchTopics;
    }
    return true;
  });

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <aside className="relative w-full max-w-md h-full bg-obsidian-875 border-r border-obsidian-700 shadow-2xl flex flex-col animate-fade-up">
        <div className="px-4 py-3.5 border-b border-obsidian-700/80 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Problem List</h2>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
              {solvedIds.size} / {problems.length} Solved
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-obsidian-750 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 border-b border-obsidian-700/70 space-y-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title or topic..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-obsidian-900 border border-obsidian-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(['ALL', 'Easy', 'Medium', 'Hard'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDiffFilter(d)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition ${
                  diffFilter === d
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                    : 'bg-obsidian-850 border-obsidian-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                {d === 'ALL' ? 'All' : d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setOnlyStarred((v) => !v)}
              className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition ${
                onlyStarred
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-obsidian-850 border-obsidian-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Star className={`w-3 h-3 ${onlyStarred ? 'fill-amber-400' : ''}`} />
              Starred
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No matching problems found.
            </div>
          ) : (
            filtered.map((p) => {
              const extra = PROBLEM_EXTRAS[p.id];
              const isActive = p.id === activeProblemId;
              const isSolved = solvedIds.has(p.id);
              const isStarred = starredIds.has(p.id);

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onSelect(p.id);
                    onClose();
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition flex items-center justify-between gap-3 ${
                    isActive
                      ? 'bg-obsidian-750/90 border-cyan-500/40'
                      : 'bg-transparent border-transparent hover:bg-obsidian-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-4 shrink-0 flex items-center justify-center">
                      {isSolved ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full bg-obsidian-600" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">
                        {extra ? `${extra.number}. ` : ''}
                        {p.title}
                      </div>
                      {extra && (
                        <div className="text-[10.5px] text-slate-500 truncate mt-0.5">
                          {extra.topics.join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isStarred && <Star className="w-3 h-3 text-amber-400 fill-amber-400" />}
                    <span
                      className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full border ${getDifficultyBadge(
                        p.difficulty,
                      )}`}
                    >
                      {p.difficulty}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}

