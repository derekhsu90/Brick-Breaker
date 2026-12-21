import { PersistedProgress } from './types';

const STORAGE_KEY = 'yaozhuan_brick_breaker_v1';

export function loadProgress(): PersistedProgress {
  if (typeof window === 'undefined') {
    return { bestScore: 0, highestUnlockedLevel: 0, muted: false };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bestScore: 0, highestUnlockedLevel: 0, muted: false };
    const parsed = JSON.parse(raw) as Partial<PersistedProgress>;
    return {
      bestScore: typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore) ? Math.max(0, Math.floor(parsed.bestScore)) : 0,
      highestUnlockedLevel:
        typeof parsed.highestUnlockedLevel === 'number' && Number.isFinite(parsed.highestUnlockedLevel)
          ? Math.max(0, Math.floor(parsed.highestUnlockedLevel))
          : 0,
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { bestScore: 0, highestUnlockedLevel: 0, muted: false };
  }
}

export function saveProgress(progress: PersistedProgress): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota or private mode failures
  }
}
