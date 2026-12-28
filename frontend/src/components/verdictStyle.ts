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
        badge: 'bg-acid/12 text-acid border-acid/30',
        text: 'text-acid',
        border: 'border-acid/30',
        bg: 'bg-acid/10',
        dot: 'bg-acid',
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
        badge: 'bg-sage/20 text-ivory border-sage/40',
        text: 'text-ivory',
        border: 'border-sage/40',
        bg: 'bg-sage/15',
        dot: 'bg-acid',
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
      return 'bg-acid/10 text-acid border-acid/25';
    case 'medium':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/25';
    case 'hard':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/25';
    default:
      return 'bg-sage/15 text-ivory-muted border-sage/30';
  }
}

