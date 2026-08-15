import { describe, expect, test } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import { contentEvidenceToContext } from '../../src/model/ContentEvidenceAdapter';
import { buildRetrievedContentFindModelRequest } from '../../src/model/content-understanding';
import type { ContentEvidence } from '../../src/content/content-evidence-selector';

const snapshot: PageContentSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/refunds',
  title: 'Refund Policy',
  blocks: [
    { id: 'c1', type: 'heading', level: 1, text: 'Refund Policy' },
    { id: 'c2', type: 'paragraph', text: 'Customers may request a refund within 30 days of purchase.' },
    { id: 'c3', type: 'heading', level: 2, text: 'Eligibility' },
    { id: 'c4', type: 'paragraph', text: 'Annual subscriptions are eligible.' },
    { id: 'c5', type: 'paragraph', text: 'This block should not appear in the evidence context.' },
  ],
};

const evidence: ContentEvidence[] = [
  {
    chunkId: 'chunk-1',
    blockIds: ['c2'],
    text: 'Customers may request a refund within 30 days of purchase.',
    score: 180,
    matchedTerms: ['refund', 'days'],
  },
  {
    chunkId: 'chunk-2',
    blockIds: ['c3', 'c4'],
    text: 'Eligibility\n\nAnnual subscriptions are eligible.',
    score: 150,
    matchedTerms: ['eligibility'],
  },
];

describe('ContentEvidenceAdapter', () => {
  test('serializes compact evidence context with preserved block ids', () => {
    const context = contentEvidenceToContext('When can I request a refund?', snapshot, evidence);

    expect(context).toContain('PAGE');
    expect(context).toContain('QUERY');
    expect(context).toContain('EVIDENCE');
    expect(context).toContain('[chunk-1]');
    expect(context).toContain('heading: "Refund Policy"');
    expect(context).toContain('blocks: c2');
    expect(context).toContain('[c2] PARAGRAPH');
    expect(context).toContain('Customers may request a refund within 30 days of purchase.');
    expect(context).toContain('[chunk-2]');
    expect(context).toContain('heading: Eligibility');
    expect(context).toContain('blocks: c3,c4');
    expect(context).not.toContain('c5');
  });

  test('builds deterministic evidence-aware model requests', () => {
    const first = buildRetrievedContentFindModelRequest('When can I request a refund?', snapshot, evidence);
    const second = buildRetrievedContentFindModelRequest('When can I request a refund?', snapshot, evidence);

    expect(first).toEqual(second);
    expect(first.context).toBe(contentEvidenceToContext('When can I request a refund?', snapshot, evidence));
    expect(first.prompt).toContain('Use only the supplied evidence blocks.');
    expect(first.prompt).toContain('Only reference block IDs that appear in the supplied evidence.');
    expect(first.prompt).toContain('relevance is your assessment of the evidence, not a retrieval score.');
  });

  test('renders empty evidence deterministically', () => {
    const context = contentEvidenceToContext('refund', snapshot, []);

    expect(context).toContain('EVIDENCE');
    expect(context).toContain('(none)');
  });
});
