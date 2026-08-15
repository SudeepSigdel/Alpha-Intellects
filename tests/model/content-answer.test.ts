import { describe, expect, test, vi } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import { contentEvidenceToContext } from '../../src/model/ContentEvidenceAdapter';
import {
  buildPageAnswerModelRequest,
  buildPageAnswerPrompt,
  generatePageAnswer,
  parsePageAnswer,
} from '../../src/model/content-understanding';
import type { ContentEvidence } from '../../src/content/content-evidence-selector';
import type { Model } from '../../src/model/types';

const snapshot: PageContentSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/refunds',
  title: 'Refund Policy',
  blocks: [
    { id: 'c1', type: 'heading', level: 1, text: 'Refund Policy' },
    { id: 'c2', type: 'paragraph', text: 'Customers may request a refund within 30 days of purchase.' },
    { id: 'c3', type: 'heading', level: 2, text: 'Eligibility' },
    { id: 'c4', type: 'paragraph', text: 'Annual subscriptions are eligible for refunds.' },
  ],
};

const evidence: ContentEvidence[] = [
  {
    chunkId: 'chunk-1',
    blockIds: ['c1', 'c2'],
    text: 'Refund Policy\n\nCustomers may request a refund within 30 days of purchase.',
    score: 900,
    matchedTerms: ['refund', '30 days'],
  },
];

describe('content answer understanding', () => {
  test('builds a deterministic answer prompt with strict output rules', () => {
    const prompt = buildPageAnswerPrompt('When can I request a refund?', snapshot, evidence);

    expect(prompt).toContain('Use only the supplied evidence blocks.');
    expect(prompt).toContain('Do not invent block IDs.');
    expect(prompt).toContain('If the evidence does not answer the question, say so explicitly in the answer.');
    expect(prompt).toContain('snapshotId: "s1"');
    expect(prompt).toContain('query: "When can I request a refund?"');
    expect(prompt).toContain(contentEvidenceToContext('When can I request a refund?', snapshot, evidence));
    expect(prompt).toContain('"answer": "Concise answer grounded in the supplied evidence."');
  });

  test('builds deterministic model requests for the same query and evidence', () => {
    const first = buildPageAnswerModelRequest('When can I request a refund?', snapshot, evidence);
    const second = buildPageAnswerModelRequest('When can I request a refund?', snapshot, evidence);

    expect(first).toEqual(second);
    expect(first.context).toBe(contentEvidenceToContext('When can I request a refund?', snapshot, evidence));
    expect(first.prompt).toBe(buildPageAnswerPrompt('When can I request a refund?', snapshot, evidence));
  });

  test('parses validated page answers from model output', () => {
    const result = parsePageAnswer(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      answer: 'You can request a refund within 30 days of purchase.',
      evidence: [
        {
          blockId: 'c2',
          relevance: 'high',
          reason: 'This block directly states the refund deadline.',
        },
      ],
    }), snapshot, ['c2']);

    expect(result).toEqual({
      version: 1,
      snapshotId: 's1',
      answer: 'You can request a refund within 30 days of purchase.',
      evidence: [
        {
          blockId: 'c2',
          relevance: 'high',
          reason: 'This block directly states the refund deadline.',
        },
      ],
    });
  });

  test('rejects malformed, wrapped, invalid, and unknown answer output', () => {
    expect(() => parsePageAnswer('```json\n{"version":1}\n```', snapshot, ['c2'])).toThrow();
    expect(() => parsePageAnswer('not json', snapshot, ['c2'])).toThrow();
    expect(() => parsePageAnswer(JSON.stringify({
      version: 2,
      snapshotId: 's1',
      answer: 'Broken',
      evidence: [],
    }), snapshot, ['c2'])).toThrow();
    expect(() => parsePageAnswer(JSON.stringify({
      version: 1,
      snapshotId: 'wrong',
      answer: 'Broken',
      evidence: [],
    }), snapshot, ['c2'])).toThrow();
    expect(() => parsePageAnswer(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      evidence: [],
    }), snapshot, ['c2'])).toThrow();
    expect(() => parsePageAnswer(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      answer: 'Broken',
    }), snapshot, ['c2'])).toThrow();
    expect(() => parsePageAnswer(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      answer: 'Broken',
      evidence: [
        {
          blockId: 'c4',
          relevance: 'high',
          reason: 'Wrong block.',
        },
      ],
    }), snapshot, ['c2'])).toThrow();
    expect(() => parsePageAnswer(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      answer: 'Broken',
      evidence: [],
      status: 'maybe',
    }), snapshot, ['c2'])).toThrow();
    expect(() => parsePageAnswer(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      answer: 'Broken',
      evidence: [
        {
          blockId: 'c2',
          relevance: 'high',
          reason: 'First.',
        },
        {
          blockId: 'c2',
          relevance: 'medium',
          reason: 'Duplicate.',
        },
      ],
    }), snapshot, ['c2'])).toThrow();
    expect(() => parsePageAnswer(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      answer: 'Broken',
      evidence: [],
      extra: true,
    }), snapshot, ['c2'])).toThrow();
  });

  test('supports an empty evidence list for insufficient answers', () => {
    const result = parsePageAnswer(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      answer: "I couldn't find enough information on this page to answer that.",
      evidence: [],
    }), snapshot, []);

    expect(result.evidence).toEqual([]);
  });

  test('generatePageAnswer validates the structured model output', async () => {
    const model: Model = {
      initialize: vi.fn(),
      generate: vi.fn(async () => ({
        text: JSON.stringify({
          version: 1,
          snapshotId: 's1',
          answer: 'You can request a refund within 30 days of purchase.',
          evidence: [
            {
              blockId: 'c2',
              relevance: 'high',
              reason: 'This block directly states the refund deadline.',
            },
          ],
        }),
      })),
      dispose: vi.fn(),
    };

    const result = await generatePageAnswer(model, 'When can I request a refund?', snapshot, evidence);

    expect(result.answer).toContain('30 days of purchase');
    expect(model.generate).toHaveBeenCalledWith(expect.objectContaining({
      task: 'Answer the page question: When can I request a refund?',
      prompt: buildPageAnswerPrompt('When can I request a refund?', snapshot, evidence),
    }));
  });
});
