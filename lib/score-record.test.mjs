import assert from 'node:assert/strict';
import test from 'node:test';
import { BEST_SCORE_KEY, recordBestScore } from './score-record.ts';

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
  };
}

test('recording before a manual restart saves the current round score', () => {
  const storage = createStorage({ [BEST_SCORE_KEY]: '120' });
  const best = recordBestScore(storage, 120, 360);
  assert.equal(best, 360);
  assert.equal(storage.getItem(BEST_SCORE_KEY), '360');
});

test('recording at game over never overwrites a higher saved score', () => {
  const storage = createStorage({ [BEST_SCORE_KEY]: '840' });
  const best = recordBestScore(storage, 700, 640);
  assert.equal(best, 840);
  assert.equal(storage.getItem(BEST_SCORE_KEY), '840');
});

test('a storage failure still returns the round record for the current UI', () => {
  const storage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.equal(recordBestScore(storage, 90, 180), 180);
});
