export const BEST_SCORE_KEY = 'pku-mascot-orbit-best';

export type ScoreStorage = Pick<Storage, 'getItem' | 'setItem'>;

function parseScore(value: string | null) {
  const score = Number.parseInt(value ?? '', 10);
  return Number.isSafeInteger(score) ? Math.max(0, score) : 0;
}

export function readBestScore(storage: ScoreStorage | null | undefined) {
  try {
    return parseScore(storage?.getItem(BEST_SCORE_KEY) ?? null);
  } catch {
    return 0;
  }
}

export function recordBestScore(
  storage: ScoreStorage | null | undefined,
  currentBest: number,
  score: number,
) {
  const best = Math.max(0, currentBest, score, readBestScore(storage));
  try {
    storage?.setItem(BEST_SCORE_KEY, String(best));
  } catch {
    // Private browsing or denied storage must not prevent a new round.
  }
  return best;
}
