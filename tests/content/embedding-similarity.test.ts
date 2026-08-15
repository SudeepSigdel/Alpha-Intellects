import { describe, expect, test } from 'vitest';

import { cosineSimilarity } from '../../src/content/content-embedding';

describe('cosineSimilarity', () => {
  test('returns one for identical vectors', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 6);
  });

  test('returns zero for orthogonal vectors', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 6);
  });

  test('returns negative one for opposite vectors', () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 6);
  });

  test('returns zero for zero vectors and mismatched dimensions', () => {
    expect(cosineSimilarity([0, 0, 0], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
  });

  test('never produces NaN or Infinity when values are non-finite', () => {
    const score = cosineSimilarity([Number.POSITIVE_INFINITY, 1], [1, 1]);

    expect(Number.isFinite(score)).toBe(true);
    expect(score).toBeGreaterThanOrEqual(0);
  });
});
