import { describe, expect, test } from 'vitest';

import {
  normalizeRetrievalText,
  tokenizeRetrievalQuery,
  tokenizeRetrievalText,
} from '../../src/content/content-normalizer';

describe('content normalizer', () => {
  test('normalizes casing, whitespace, and punctuation', () => {
    expect(normalizeRetrievalText('  REFUND   deadline?  ')).toBe('refund deadline');
    expect(tokenizeRetrievalText('Refund   deadline')).toEqual(['refund', 'deadline']);
  });

  test('normalizes unicode punctuation variants', () => {
    expect(normalizeRetrievalText('“Refund” — policy…')).toBe('refund policy');
    expect(tokenizeRetrievalQuery('The refund deadline?')).toEqual(['refund', 'deadline']);
  });

  test('returns an empty string for empty input', () => {
    expect(normalizeRetrievalText('')).toBe('');
    expect(tokenizeRetrievalText('')).toEqual([]);
  });
});

