import { describe, expect, test } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import { DeterministicContentChunker } from '../../src/content/content-chunker';

const snapshot: PageContentSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/refunds',
  title: 'Refund Policy',
  blocks: [
    { id: 'c1', type: 'heading', level: 1, text: 'Refund Policy' },
    { id: 'c2', type: 'paragraph', text: 'Customers may request a refund within 30 days.' },
    { id: 'c3', type: 'paragraph', text: 'The subscription must not have been materially used.' },
    { id: 'c4', type: 'heading', level: 2, text: 'Eligibility' },
    { id: 'c5', type: 'list-item', text: 'Annual subscriptions are eligible.' },
    { id: 'c6', type: 'code', text: 'const refund = true;' },
    { id: 'c7', type: 'table-row', text: 'Plan | Refundable' },
  ],
};

describe('DeterministicContentChunker', () => {
  test('groups headings and related blocks into deterministic chunks', () => {
    const chunker = new DeterministicContentChunker();
    const chunks = chunker.chunk(snapshot);

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toEqual({
      id: 'chunk-1',
      blockIds: ['c1', 'c2', 'c3'],
      text: 'Refund Policy\n\nCustomers may request a refund within 30 days.\n\nThe subscription must not have been materially used.',
      heading: 'Refund Policy',
      headingBlockId: 'c1',
    });
    expect(chunks[1]).toEqual({
      id: 'chunk-2',
      blockIds: ['c4', 'c5', 'c6', 'c7'],
      text: 'Eligibility\n\nAnnual subscriptions are eligible.\n\nconst refund = true;\n\nPlan | Refundable',
      heading: 'Eligibility',
      headingBlockId: 'c4',
    });
  });

  test('preserves headingless content and does not duplicate block ids when a chunk splits', () => {
    const chunker = new DeterministicContentChunker(2, 120);
    const chunks = chunker.chunk({
      snapshotId: 's2',
      url: 'https://example.com/notes',
      title: 'Notes',
      blocks: [
        { id: 'a1', type: 'heading', level: 1, text: 'Notes' },
        { id: 'a2', type: 'paragraph', text: 'First note.' },
        { id: 'a3', type: 'paragraph', text: 'Second note.' },
        { id: 'a4', type: 'paragraph', text: 'Third note.' },
      ],
    });

    expect(chunks.map((chunk) => chunk.id)).toEqual(['chunk-1', 'chunk-2']);
    expect(new Set(chunks.flatMap((chunk) => chunk.blockIds)).size).toBe(4);
    expect(chunks[1].heading).toBe('Notes');
    expect(chunks[1].headingBlockId).toBeUndefined();
  });

  test('returns an empty list for empty pages', () => {
    const chunker = new DeterministicContentChunker();
    const chunks = chunker.chunk({
      snapshotId: 'empty',
      url: 'https://example.com/empty',
      title: 'Empty',
      blocks: [],
    });

    expect(chunks).toEqual([]);
  });
});

