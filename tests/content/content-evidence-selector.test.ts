import { describe, expect, test } from 'vitest';

import { DeterministicContentEvidenceSelector } from '../../src/content/content-evidence-selector';
import type { RetrievedContentChunk } from '../../src/content/content-retriever';

const retrieved: RetrievedContentChunk[] = [
  {
    chunk: {
      id: 'chunk-3',
      blockIds: ['c3'],
      text: 'Shipping policies.',
    },
    score: 20,
    matchedTerms: ['shipping'],
  },
  {
    chunk: {
      id: 'chunk-1',
      blockIds: ['c1', 'c2'],
      text: 'Refund policy.\n\nCustomers may request a refund within 30 days.',
    },
    score: 40,
    matchedTerms: ['refund', 'days'],
  },
  {
    chunk: {
      id: 'chunk-2',
      blockIds: ['c4'],
      text: 'Eligibility details.',
    },
    score: 30,
    matchedTerms: ['eligibility'],
  },
];

describe('DeterministicContentEvidenceSelector', () => {
  test('selects top candidates and returns them in document order', () => {
    const selector = new DeterministicContentEvidenceSelector();
    const evidence = selector.select(retrieved, { maxChunks: 2, maxCharacters: 1_000 });

    expect(evidence.map((item) => item.chunkId)).toEqual(['chunk-1', 'chunk-2']);
    expect(evidence[0].blockIds).toEqual(['c1', 'c2']);
    expect(evidence[0].matchedTerms).toEqual(['refund', 'days']);
  });

  test('respects the maxCharacters budget', () => {
    const selector = new DeterministicContentEvidenceSelector();
    const evidence = selector.select(retrieved, { maxChunks: 4, maxCharacters: 25 });

    expect(evidence).toHaveLength(1);
    expect(evidence[0].chunkId).toBe('chunk-1');
  });

  test('deduplicates overlapping or identical evidence', () => {
    const selector = new DeterministicContentEvidenceSelector();
    const evidence = selector.select([
      retrieved[1],
      {
        ...retrieved[1],
        score: 10,
      },
      retrieved[2],
    ]);

    expect(evidence.map((item) => item.chunkId)).toEqual(['chunk-1', 'chunk-2']);
  });

  test('returns an empty list for empty retrieval results', () => {
    const selector = new DeterministicContentEvidenceSelector();

    expect(selector.select([])).toEqual([]);
  });
});

