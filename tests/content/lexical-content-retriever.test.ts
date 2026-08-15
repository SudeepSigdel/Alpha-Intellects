import { describe, expect, test } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import { LexicalContentRetriever } from '../../src/content/lexical-content-retriever';

const refundSnapshot: PageContentSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/refunds',
  title: 'Refund Policy',
  blocks: [
    { id: 'c1', type: 'heading', level: 1, text: 'Refund Policy' },
    { id: 'c2', type: 'paragraph', text: 'Customers may request a refund within 30 days of purchase.' },
    { id: 'c3', type: 'heading', level: 2, text: 'Eligibility' },
    { id: 'c4', type: 'paragraph', text: 'Annual subscriptions are eligible.' },
    { id: 'c5', type: 'heading', level: 2, text: 'Cancellation Terms' },
    { id: 'c6', type: 'paragraph', text: 'Cancellation requests are handled separately.' },
  ],
};

const titleOnlySnapshot: PageContentSnapshot = {
  snapshotId: 's2',
  url: 'https://example.com/shipping',
  title: 'Shipping Policy',
  blocks: [
    { id: 't1', type: 'heading', level: 1, text: 'Overview' },
    { id: 't2', type: 'paragraph', text: 'This page describes support contacts and site information.' },
    { id: 't3', type: 'heading', level: 2, text: 'Details' },
    { id: 't4', type: 'paragraph', text: 'More unrelated content appears here.' },
  ],
};

describe('LexicalContentRetriever', () => {
  test('ranks exact phrase matches first', () => {
    const retriever = new LexicalContentRetriever();
    const results = retriever.retrieve({ query: 'refund within 30 days', limit: 3 }, refundSnapshot);

    expect(results[0].chunk.id).toBe('chunk-1');
    expect(results[0].matchedTerms).toEqual(['refund', 'within', '30', 'days']);
  });

  test('uses heading and title signals when body text does not directly match', () => {
    const retriever = new LexicalContentRetriever();
    const results = retriever.retrieve({ query: 'shipping policy', limit: 2 }, titleOnlySnapshot);

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].chunk.id).toBe('chunk-1');
  });

  test('returns matches in stable document order when scores tie', () => {
    const tieSnapshot: PageContentSnapshot = {
      snapshotId: 's3',
      url: 'https://example.com/policy',
      title: 'Policy',
      blocks: [
        { id: 'a1', type: 'heading', level: 1, text: 'Alpha' },
        { id: 'a2', type: 'paragraph', text: 'Policy details appear here.' },
        { id: 'b1', type: 'heading', level: 1, text: 'Beta' },
        { id: 'b2', type: 'paragraph', text: 'Policy details appear here.' },
      ],
    };
    const retriever = new LexicalContentRetriever();
    const results = retriever.retrieve({ query: 'policy', limit: 2 }, tieSnapshot);

    expect(results.map((entry) => entry.chunk.id)).toEqual(['chunk-1', 'chunk-2']);
  });

  test('favors chunks with repeated query terms and multiple token matches', () => {
    const retriever = new LexicalContentRetriever();
    const results = retriever.retrieve({ query: 'refund refund deadline', limit: 3 }, {
      snapshotId: 's4',
      url: 'https://example.com/mixed',
      title: 'Mixed',
      blocks: [
        { id: 'm1', type: 'heading', level: 1, text: 'Refund deadline' },
        { id: 'm2', type: 'paragraph', text: 'Refund deadline refund deadline.' },
        { id: 'm3', type: 'heading', level: 1, text: 'Other' },
        { id: 'm4', type: 'paragraph', text: 'Unrelated content.' },
      ],
    });

    expect(results[0].chunk.id).toBe('chunk-1');
    expect(results[0].matchedTerms).toEqual(['refund', 'deadline']);
  });

  test('returns no matches for empty or irrelevant queries', () => {
    const retriever = new LexicalContentRetriever();

    expect(retriever.retrieve({ query: '   ' }, refundSnapshot)).toEqual([]);
    expect(retriever.retrieve({ query: 'zebra' }, refundSnapshot)).toEqual([]);
  });
});
