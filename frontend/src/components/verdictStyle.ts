import { Verdict } from '../types';

export interface VerdictMeta {
  badge: string;
  text: string;
  border: string;
  bg: string;
  dot: string;
}

export function getVerdictMeta(verdict: Verdict): VerdictMeta {
  switch (verdict) {
    case 'Accepted':
    case 'Executed':
      return {
        badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        text: 'text-emerald-400',
        border: 'border-emerald-500/30',
        bg: 'bg-emerald-500/10',
        dot: 'bg-emerald-400',
      };
    case 'Time Limit Exceeded':
      return {
        badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        text: 'text-amber-400',
        border: 'border-amber-500/30',
        bg: 'bg-amber-500/10',
        dot: 'bg-amber-400',
      };
    case 'Pending':
      return {
        badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
        text: 'text-cyan-400',
        border: 'border-cyan-500/30',
        bg: 'bg-cyan-500/10',
        dot: 'bg-cyan-400',
      };
    case 'Wrong Answer':
    case 'Compilation Error':
    case 'Runtime Error':
    case 'Memory Limit Exceeded':
    case 'Internal Error':
    default:
      return {
        badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
        text: 'text-rose-400',
        border: 'border-rose-500/30',
        bg: 'bg-rose-500/10',
        dot: 'bg-rose-400',
      };
  }
}

export function getDifficultyBadge(difficulty: string): string {
  switch (difficulty.toLowerCase()) {
    case 'easy':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25';
    case 'medium':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/25';
    case 'hard':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/25';
    default:
      return 'bg-slate-500/10 text-slate-300 border-slate-500/25';
  }
}

