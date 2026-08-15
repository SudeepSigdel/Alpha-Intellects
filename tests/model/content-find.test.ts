import { describe, expect, test, vi } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import { pageContentToContext } from '../../src/model/ContentContextAdapter';
import {
  buildContentFindModelRequest,
  buildContentFindPrompt,
  buildRetrievedContentFindModelRequest,
  findContentMatches,
  parseContentFindResult,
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
    { id: 'c4', type: 'paragraph', text: 'Processing usually takes 5 to 7 business days.' },
  ],
};

const otherSnapshot: PageContentSnapshot = {
  snapshotId: 's2',
  url: 'https://example.com/other',
  title: 'Other',
  blocks: [
    { id: 'x1', type: 'paragraph', text: 'Completely different page.' },
  ],
};

const emptySnapshot: PageContentSnapshot = {
  snapshotId: 's-empty',
  url: 'https://example.com/empty',
  title: 'Empty',
  blocks: [],
};

describe('content finding understanding', () => {
  test('builds a deterministic find prompt with strict output rules', () => {
    const prompt = buildContentFindPrompt('How long do I have to request a refund?', snapshot);

    expect(prompt).toContain('Do not reference block IDs that are not present in the supplied content.');
    expect(prompt).toContain('relevance must be one of high, medium, or low.');
    expect(prompt).toContain('snapshotId: "s1"');
    expect(prompt).toContain('query: "How long do I have to request a refund?"');
    expect(prompt).toContain(pageContentToContext(snapshot));
    expect(prompt).toContain('"blockId": "c2"');
  });

  test('builds a deterministic model request for the same query and snapshot', () => {
    const first = buildContentFindModelRequest('refund policy', snapshot);
    const second = buildContentFindModelRequest('refund policy', snapshot);

    expect(first).toEqual(second);
    expect(first.task).toBe('Find the page content relevant to: refund policy');
    expect(first.context).toBe(pageContentToContext(snapshot));
    expect(first.prompt).toBe(buildContentFindPrompt('refund policy', snapshot));
  });

  test('builds a retrieval-aware request from selected evidence only', () => {
    const evidence: ContentEvidence[] = [
      {
        chunkId: 'chunk-1',
        blockIds: ['c2'],
        text: 'Customers may request a refund within 30 days of purchase.',
        score: 180,
        matchedTerms: ['refund', 'days'],
      },
    ];

    const request = buildRetrievedContentFindModelRequest('How long do I have to request a refund?', snapshot, evidence);

    expect(request.context).toContain('EVIDENCE');
    expect(request.context).toContain('[chunk-1]');
    expect(request.context).toContain('blocks: c2');
    expect(request.context).not.toContain('c3');
    expect(request.prompt).toContain('Use only the supplied evidence blocks.');
    expect(request.prompt).toContain('Only reference block IDs that appear in the supplied evidence.');
  });

  test('parses and returns validated content matches from model output', async () => {
    const model: Model = {
      initialize: vi.fn(),
      generate: vi.fn(async () => ({
        text: JSON.stringify({
          version: 1,
          snapshotId: 's1',
          matches: [
            {
              blockId: 'c2',
              relevance: 'high',
              reason: 'This block directly states the refund request period.',
            },
            {
              blockId: 'c4',
              relevance: 'medium',
              reason: 'This block mentions the refund processing time.',
            },
          ],
        }),
      })),
      dispose: vi.fn(),
    };

    const result = await findContentMatches(model, 'How long do I have to request a refund?', snapshot);

    expect(result).toEqual({
      version: 1,
      snapshotId: 's1',
      matches: [
        {
          blockId: 'c2',
          relevance: 'high',
          reason: 'This block directly states the refund request period.',
        },
        {
          blockId: 'c4',
          relevance: 'medium',
          reason: 'This block mentions the refund processing time.',
        },
      ],
    });
    expect(model.generate).toHaveBeenCalledWith(expect.objectContaining({
      task: 'Find the page content relevant to: How long do I have to request a refund?',
      prompt: buildContentFindPrompt('How long do I have to request a refund?', snapshot),
    }));
  });

  test('supports empty snapshots and empty match lists', () => {
    const result = parseContentFindResult(JSON.stringify({
      version: 1,
      snapshotId: 's-empty',
      matches: [],
    }), emptySnapshot);

    expect(result).toEqual({
      version: 1,
      snapshotId: 's-empty',
      matches: [],
    });
  });

  test('rejects malformed JSON, wrapped output, invalid ids, and duplicate matches', () => {
    expect(() => parseContentFindResult('```json\n{"version":1}\n```', snapshot)).toThrow();
    expect(() => parseContentFindResult('not json', snapshot)).toThrow();
    expect(() => parseContentFindResult(JSON.stringify({
      version: 2,
      snapshotId: 's1',
      matches: [],
    }), snapshot)).toThrow();
    expect(() => parseContentFindResult(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      matches: [
        {
          blockId: 'x1',
          relevance: 'high',
          reason: 'Wrong snapshot.',
        },
      ],
    }), snapshot)).toThrow();
    expect(() => parseContentFindResult(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      matches: [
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
    }), snapshot)).toThrow();
  });

  test('rejects malformed match fields and snapshot mismatches', () => {
    expect(() => parseContentFindResult(JSON.stringify({
      version: 1,
      snapshotId: 'other',
      matches: [],
    }), snapshot)).toThrow();
    expect(() => parseContentFindResult(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      matches: [
        {
          blockId: 'c2',
          relevance: 'urgent',
          reason: 'Invalid relevance.',
        },
      ],
    }), snapshot)).toThrow();
    expect(() => parseContentFindResult(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      matches: [
        {
          blockId: 'c2',
          relevance: 'high',
        },
      ],
    }), snapshot)).toThrow();
  });

  test('rejects references from another snapshot', () => {
    expect(() => parseContentFindResult(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      matches: [
        {
          blockId: otherSnapshot.blocks[0].id,
          relevance: 'high',
          reason: 'Block exists elsewhere.',
        },
      ],
    }), snapshot)).toThrow();
  });
});
