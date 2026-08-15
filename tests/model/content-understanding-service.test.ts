import { describe, expect, test, vi } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import {
  buildPageAnswerModelRequest,
  buildRetrievedContentFindModelRequest,
  buildSummaryModelRequest,
} from '../../src/model/content-understanding';
import {
  ContentUnderstandingError,
  ContentUnderstandingService,
} from '../../src/model/ContentUnderstandingService';
import type { ContentEvidence } from '../../src/content/content-evidence-selector';
import type { ContentChunker } from '../../src/content/content-chunker';
import type { ContentRetriever, RetrievedContentChunk } from '../../src/content/content-retriever';
import type { ContentEvidenceSelector } from '../../src/content/content-evidence-selector';
import type { Model, ModelRequest, ModelResponse } from '../../src/model/types';
import { HybridContentRetriever } from '../../src/content/hybrid-content-retriever';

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

const emptySnapshot: PageContentSnapshot = {
  snapshotId: 's-empty',
  url: 'https://example.com/empty',
  title: 'Empty',
  blocks: [],
};

function createModel(generate: (request: ModelRequest) => Promise<ModelResponse>): Model {
  return {
    initialize: vi.fn(),
    generate,
    dispose: vi.fn(),
  };
}

function createRetrievalOptions(
  retrieved: readonly RetrievedContentChunk[],
  evidence: readonly ContentEvidence[],
): {
  chunker: ContentChunker;
  retriever: ContentRetriever;
  evidenceSelector: ContentEvidenceSelector;
} {
  return {
    chunker: {
      chunk: vi.fn(() => []),
    },
    retriever: {
      retrieve: vi.fn(() => retrieved),
    },
    evidenceSelector: {
      select: vi.fn(() => evidence),
    },
  };
}

describe('ContentUnderstandingService', () => {
  test('summarizes current page content through the model and validates the response', async () => {
    const generate = vi.fn(async () => ({
      text: JSON.stringify({
        version: 1,
        snapshotId: 's1',
        summary: 'The page explains the refund policy and eligibility requirements.',
        keyPoints: [
          'Refund requests must be submitted within 30 days.',
          'Annual subscriptions are eligible for refunds.',
        ],
      }),
    }));
    const service = new ContentUnderstandingService(
      createModel(generate),
      vi.fn(async () => snapshot),
    );

    const result = await service.summarize();

    expect(result).toEqual({
      version: 1,
      snapshotId: 's1',
      summary: 'The page explains the refund policy and eligibility requirements.',
      keyPoints: [
        'Refund requests must be submitted within 30 days.',
        'Annual subscriptions are eligible for refunds.',
      ],
    });
    expect(generate).toHaveBeenCalledWith(buildSummaryModelRequest(snapshot));
  });

  test('summarize propagates extraction failures with a content-understanding error', async () => {
    const service = new ContentUnderstandingService(
      createModel(vi.fn()),
      vi.fn(async () => {
        throw new Error('content extraction failed');
      }),
    );

    const outcome = service.summarize();

    await expect(outcome).rejects.toBeInstanceOf(ContentUnderstandingError);
    await expect(outcome).rejects.toMatchObject({
      code: 'EXTRACTION_FAILED',
    });
  });

  test('summarize wraps malformed model output', async () => {
    const service = new ContentUnderstandingService(
      createModel(vi.fn(async () => ({ text: '```json\n{"version":1}\n```' }))),
      vi.fn(async () => snapshot),
    );

    await expect(service.summarize()).rejects.toMatchObject({
      code: 'MALFORMED_MODEL_OUTPUT',
    });
  });

  test('summarize wraps model failures', async () => {
    const service = new ContentUnderstandingService(
      createModel(vi.fn(async () => {
        throw new Error('model failed');
      })),
      vi.fn(async () => snapshot),
    );

    await expect(service.summarize()).rejects.toMatchObject({
      code: 'MODEL_FAILURE',
    });
  });

  test('summarize handles empty pages', async () => {
    const generate = vi.fn(async () => ({
      text: JSON.stringify({
        version: 1,
        snapshotId: 's-empty',
        summary: 'No visible content is present.',
        keyPoints: ['The page is empty.'],
      }),
    }));
    const service = new ContentUnderstandingService(
      createModel(generate),
      vi.fn(async () => emptySnapshot),
    );

    const result = await service.summarize();

    expect(result.snapshotId).toBe('s-empty');
    expect(generate).toHaveBeenCalledWith(buildSummaryModelRequest(emptySnapshot));
  });

  test('findContent builds evidence-aware model requests and validates the response', async () => {
    const evidence: ContentEvidence[] = [
      {
        chunkId: 'chunk-1',
        blockIds: ['c1', 'c2'],
        text: 'Refund Policy\n\nCustomers may request a refund within 30 days of purchase.',
        score: 185,
        matchedTerms: ['refund', '30 days'],
      },
    ];
    const retrieved: RetrievedContentChunk[] = [
      {
        chunk: {
          id: 'chunk-1',
          blockIds: ['c1', 'c2'],
          text: 'Refund Policy\n\nCustomers may request a refund within 30 days of purchase.',
          heading: 'Refund Policy',
          headingBlockId: 'c1',
        },
        score: 185,
        matchedTerms: ['refund', '30 days'],
      },
    ];
    const generate = vi.fn(async (request: ModelRequest) => {
      expect(request).toEqual(buildRetrievedContentFindModelRequest(
        'How long do I have to request a refund?',
        snapshot,
        evidence,
      ));
      return {
        text: JSON.stringify({
          version: 1,
          snapshotId: 's1',
          matches: [
            {
              blockId: 'c2',
              relevance: 'high',
              reason: 'This block directly states the refund request period.',
            },
          ],
        }),
      };
    });
    const service = new ContentUnderstandingService(
      createModel(generate),
      vi.fn(async () => snapshot),
      createRetrievalOptions(retrieved, evidence),
    );

    const result = await service.findContent('How long do I have to request a refund?');

    expect(result.matches).toEqual([
      {
        blockId: 'c2',
        relevance: 'high',
        reason: 'This block directly states the refund request period.',
      },
    ]);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(service.getRetrievalDiagnostics().find).toMatchObject({
      mode: 'lexical',
      selectedEvidenceCount: 1,
    });
  });

  test('findContent continues using lexical evidence when the semantic retriever fails', async () => {
    const lexicalRetriever: ContentRetriever = {
      retrieve: vi.fn(() => [
        {
          chunk: {
            id: 'chunk-1',
            blockIds: ['c2'],
            text: 'Customers may request a refund within 30 days of purchase.',
            heading: 'Refund Policy',
            headingBlockId: 'c1',
          },
          score: 100,
          matchedTerms: ['refund', '30 days'],
          retrievalSource: 'lexical' as const,
        },
      ]),
    };
    const failingSemanticRetriever: ContentRetriever = {
      retrieve: vi.fn(async () => {
        throw new Error('semantic unavailable');
      }),
    };
    const service = new ContentUnderstandingService(
      createModel(vi.fn(async () => ({
        text: JSON.stringify({
          version: 1,
          snapshotId: 's1',
          matches: [
            {
              blockId: 'c2',
              relevance: 'high',
              reason: 'This block directly states the refund request period.',
            },
          ],
        }),
      }))),
      vi.fn(async () => snapshot),
      {
        chunker: {
          chunk: vi.fn(() => [
            {
              id: 'chunk-1',
              blockIds: ['c2'],
              text: 'Customers may request a refund within 30 days of purchase.',
              heading: 'Refund Policy',
              headingBlockId: 'c1',
            },
          ]),
        },
        retriever: new HybridContentRetriever(lexicalRetriever, failingSemanticRetriever, {
          lexicalWeight: 1,
          semanticWeight: 1,
          maxCandidates: 5,
        }),
        evidenceSelector: {
          select: vi.fn(() => [
            {
              chunkId: 'chunk-1',
              blockIds: ['c2'],
              text: 'Customers may request a refund within 30 days of purchase.',
              score: 100,
              matchedTerms: ['refund', '30 days'],
            },
          ]),
        },
      },
    );

    const result = await service.findContent('How long do I have to request a refund?');

    expect(result.matches).toEqual([
      {
        blockId: 'c2',
        relevance: 'high',
        reason: 'This block directly states the refund request period.',
      },
    ]);
  });

  test('findContent returns an empty match list when lexical retrieval finds no candidates', async () => {
    const generate = vi.fn();
    const service = new ContentUnderstandingService(
      createModel(generate),
      vi.fn(async () => snapshot),
      createRetrievalOptions([], []),
    );

    const result = await service.findContent('refund policy');

    expect(result.matches).toEqual([]);
    expect(generate).not.toHaveBeenCalled();
  });

  test('answerQuestion returns a grounded page answer when retrieval confidence is high', async () => {
    const evidence: ContentEvidence[] = [
      {
        chunkId: 'chunk-1',
        blockIds: ['c2'],
        text: 'Customers may request a refund within 30 days of purchase.',
        score: 900,
        matchedTerms: ['refund', '30 days'],
      },
    ];
    const retrieved: RetrievedContentChunk[] = [
      {
        chunk: {
          id: 'chunk-1',
          blockIds: ['c2'],
          text: 'Customers may request a refund within 30 days of purchase.',
        },
        score: 900,
        matchedTerms: ['refund', '30 days'],
      },
    ];
    const generate = vi.fn(async (request: ModelRequest) => {
      expect(request).toEqual(buildPageAnswerModelRequest(
        'How long do I have to request a refund?',
        snapshot,
        evidence,
      ));
      return {
        text: JSON.stringify({
          version: 1,
          snapshotId: 's1',
          answer: 'You can request a refund within 30 days of purchase.',
          evidence: [
            {
              blockId: 'c2',
              relevance: 'high',
              reason: 'This block directly states the refund request period.',
            },
          ],
        }),
      };
    });
    const service = new ContentUnderstandingService(
      createModel(generate),
      vi.fn(async () => snapshot),
      createRetrievalOptions(retrieved, evidence),
    );

    const result = await service.answerQuestion('How long do I have to request a refund?');

    expect(result.answer).toContain('30 days of purchase');
    expect(result.evidence).toEqual([
      {
        blockId: 'c2',
        relevance: 'high',
        reason: 'This block directly states the refund request period.',
      },
    ]);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(service.getRetrievalDiagnostics().answer).toMatchObject({
      mode: 'lexical',
      selectedEvidenceCount: 1,
    });
  });

  test('answerQuestion returns an insufficient evidence result without calling the model', async () => {
    const generate = vi.fn();
    const service = new ContentUnderstandingService(
      createModel(generate),
      vi.fn(async () => snapshot),
      createRetrievalOptions([], []),
    );

    const result = await service.answerQuestion('How long do I have to request a refund?');

    expect(result.status).toBe('insufficient_evidence');
    expect(result.answer).toContain("couldn't find enough information");
    expect(result.evidence).toEqual([]);
    expect(generate).not.toHaveBeenCalled();
  });

  test('answerQuestion returns an insufficient evidence result for weak matches without calling the model', async () => {
    const evidence: ContentEvidence[] = [
      {
        chunkId: 'chunk-1',
        blockIds: ['c2'],
        text: 'Customers may request a refund.',
        score: 80,
        matchedTerms: ['refund'],
      },
    ];
    const retrieved: RetrievedContentChunk[] = [
      {
        chunk: {
          id: 'chunk-1',
          blockIds: ['c2'],
          text: 'Customers may request a refund.',
        },
        score: 80,
        matchedTerms: ['refund'],
      },
    ];
    const generate = vi.fn();
    const service = new ContentUnderstandingService(
      createModel(generate),
      vi.fn(async () => snapshot),
      createRetrievalOptions(retrieved, evidence),
    );

    const result = await service.answerQuestion('How long do I have to request a refund?');

    expect(result.status).toBe('insufficient_evidence');
    expect(generate).not.toHaveBeenCalled();
  });

  test('answerQuestion rejects malformed model output and invalid evidence ids', async () => {
    const evidence: ContentEvidence[] = [
      {
        chunkId: 'chunk-1',
        blockIds: ['c2'],
        text: 'Customers may request a refund within 30 days of purchase.',
        score: 900,
        matchedTerms: ['refund', '30 days'],
      },
    ];
    const retrieved: RetrievedContentChunk[] = [
      {
        chunk: {
          id: 'chunk-1',
          blockIds: ['c2'],
          text: 'Customers may request a refund within 30 days of purchase.',
        },
        score: 900,
        matchedTerms: ['refund', '30 days'],
      },
    ];

    const malformedService = new ContentUnderstandingService(
      createModel(vi.fn(async () => ({ text: 'not json' }))),
      vi.fn(async () => snapshot),
      createRetrievalOptions(retrieved, evidence),
    );

    await expect(malformedService.answerQuestion('refund')).rejects.toMatchObject({
      code: 'MALFORMED_MODEL_OUTPUT',
    });

    const invalidIdService = new ContentUnderstandingService(
      createModel(vi.fn(async () => ({
        text: JSON.stringify({
          version: 1,
          snapshotId: 's1',
          answer: 'Wrong block.',
          evidence: [
            {
              blockId: 'c4',
              relevance: 'high',
              reason: 'Wrong block.',
            },
          ],
        }),
      }))),
      vi.fn(async () => snapshot),
      createRetrievalOptions(retrieved, evidence),
    );

    await expect(invalidIdService.answerQuestion('refund')).rejects.toMatchObject({
      code: 'MALFORMED_MODEL_OUTPUT',
    });
  });

  test('findContent wraps malformed model output and invalid block ids', async () => {
    const evidence: ContentEvidence[] = [
      {
        chunkId: 'chunk-1',
        blockIds: ['c1'],
        text: 'Refund Policy',
        score: 100,
        matchedTerms: ['refund'],
      },
    ];
    const malformedService = new ContentUnderstandingService(
      createModel(vi.fn(async () => ({ text: 'not json' }))),
      vi.fn(async () => snapshot),
      createRetrievalOptions([
        {
          chunk: {
            id: 'chunk-1',
            blockIds: ['c1'],
            text: 'Refund Policy',
          },
          score: 100,
          matchedTerms: ['refund'],
        },
      ], evidence),
    );
    await expect(malformedService.findContent('refund')).rejects.toMatchObject({
      code: 'MALFORMED_MODEL_OUTPUT',
    });

    const invalidIdService = new ContentUnderstandingService(
      createModel(vi.fn(async () => ({
        text: JSON.stringify({
          version: 1,
          snapshotId: 's1',
          matches: [
            {
              blockId: 'c4',
              relevance: 'high',
              reason: 'Wrong block.',
            },
          ],
        }),
      }))),
      vi.fn(async () => snapshot),
      createRetrievalOptions([
        {
          chunk: {
            id: 'chunk-1',
            blockIds: ['c1'],
            text: 'Refund Policy',
          },
          score: 100,
          matchedTerms: ['refund'],
        },
      ], evidence),
    );
    await expect(invalidIdService.findContent('refund')).rejects.toMatchObject({
      code: 'MALFORMED_MODEL_OUTPUT',
    });
  });

  test('highlightContentFindResult sorts by relevance before highlighting', async () => {
    const highlight = vi.fn(async (blockIds: readonly string[], snapshotId: string) => ({
      snapshotId,
      orderedBlockIds: blockIds,
      highlightedBlockIds: blockIds,
      missingBlockIds: [],
      scrolledBlockId: blockIds[0],
    }));
    const service = new ContentUnderstandingService(
      createModel(vi.fn()),
      vi.fn(async () => snapshot),
      { highlightContentBlocks: highlight },
    );

    const result = await service.highlightContentFindResult({
      version: 1,
      snapshotId: 's1',
      matches: [
        { blockId: 'c4', relevance: 'low', reason: 'Low' },
        { blockId: 'c1', relevance: 'high', reason: 'High 1' },
        { blockId: 'c3', relevance: 'high', reason: 'High 2' },
        { blockId: 'c2', relevance: 'medium', reason: 'Medium' },
      ],
    });

    expect(highlight).toHaveBeenCalledWith(['c1', 'c3', 'c2', 'c4'], 's1');
    expect(result.scrolledBlockId).toBe('c1');
  });

  test('highlightPageAnswer sorts answer evidence before highlighting', async () => {
    const highlight = vi.fn(async (blockIds: readonly string[], snapshotId: string) => ({
      snapshotId,
      orderedBlockIds: blockIds,
      highlightedBlockIds: blockIds,
      missingBlockIds: [],
      scrolledBlockId: blockIds[0],
    }));
    const service = new ContentUnderstandingService(
      createModel(vi.fn()),
      vi.fn(async () => snapshot),
      { highlightContentBlocks: highlight },
    );

    const result = await service.highlightPageAnswer({
      version: 1,
      snapshotId: 's1',
      answer: 'Answer',
      evidence: [
        { blockId: 'c4', relevance: 'low', reason: 'Low' },
        { blockId: 'c1', relevance: 'high', reason: 'High 1' },
        { blockId: 'c3', relevance: 'high', reason: 'High 2' },
        { blockId: 'c2', relevance: 'medium', reason: 'Medium' },
      ],
    });

    expect(highlight).toHaveBeenCalledWith(['c1', 'c3', 'c2', 'c4'], 's1');
    expect(result.scrolledBlockId).toBe('c1');
  });

  test('highlightContentFindResult rejects stale snapshot results before highlighting', async () => {
    const highlight = vi.fn();
    const service = new ContentUnderstandingService(
      createModel(vi.fn()),
      vi.fn().mockResolvedValue({
        ...snapshot,
        snapshotId: 's2',
      }),
      { highlightContentBlocks: highlight },
    );

    await expect(service.highlightContentFindResult({
      version: 1,
      snapshotId: 's1',
      matches: [
        { blockId: 'c2', relevance: 'high', reason: 'Match' },
      ],
    })).rejects.toMatchObject({
      code: 'STALE_SNAPSHOT',
    });
    expect(highlight).not.toHaveBeenCalled();
  });

  test('highlightPageAnswer rejects stale snapshot results before highlighting', async () => {
    const highlight = vi.fn();
    const service = new ContentUnderstandingService(
      createModel(vi.fn()),
      vi.fn().mockResolvedValue({
        ...snapshot,
        snapshotId: 's2',
      }),
      { highlightContentBlocks: highlight },
    );

    await expect(service.highlightPageAnswer({
      version: 1,
      snapshotId: 's1',
      answer: 'Answer',
      evidence: [
        { blockId: 'c2', relevance: 'high', reason: 'Match' },
      ],
    })).rejects.toMatchObject({
      code: 'STALE_SNAPSHOT',
    });
    expect(highlight).not.toHaveBeenCalled();
  });

  test('findContentAndHighlight combines the content result and highlight flow', async () => {
    const highlight = vi.fn(async (blockIds: readonly string[], snapshotId: string) => ({
      snapshotId,
      orderedBlockIds: blockIds,
      highlightedBlockIds: blockIds,
      missingBlockIds: [],
      scrolledBlockId: blockIds[0],
    }));
    const generate = vi.fn(async () => ({
      text: JSON.stringify({
        version: 1,
        snapshotId: 's1',
        matches: [
          { blockId: 'c2', relevance: 'high', reason: 'Match' },
        ],
      }),
    }));
    const service = new ContentUnderstandingService(
      createModel(generate),
      vi.fn(async () => snapshot),
      {
        highlightContentBlocks: highlight,
        chunker: {
          chunk: vi.fn(() => []),
        },
        retriever: {
          retrieve: vi.fn(() => [
            {
              chunk: {
                id: 'chunk-1',
                blockIds: ['c2'],
                text: 'Refund Policy',
              },
              score: 900,
              matchedTerms: ['refund'],
            },
          ]),
        },
        evidenceSelector: {
          select: vi.fn(() => [
            {
              chunkId: 'chunk-1',
              blockIds: ['c2'],
              text: 'Refund Policy',
              score: 900,
              matchedTerms: ['refund'],
            },
          ]),
        },
      },
    );

    const result = await service.findContentAndHighlight('refund deadline');

    expect(result.snapshotId).toBe('s1');
    expect(highlight).toHaveBeenCalledOnce();
  });

  test('answerQuestionAndHighlight combines the content answer and highlight flow', async () => {
    const service = new ContentUnderstandingService(
      createModel(vi.fn()),
      vi.fn(async () => snapshot),
      { highlightContentBlocks: vi.fn() },
    );

    const answerSpy = vi.spyOn(service, 'answerQuestion').mockResolvedValue({
      version: 1,
      snapshotId: 's1',
      answer: 'You can request a refund within 30 days.',
      evidence: [
        { blockId: 'c2', relevance: 'high', reason: 'Match' },
      ],
    });
    const highlightSpy = vi.spyOn(service, 'highlightPageAnswer').mockResolvedValue({
      snapshotId: 's1',
      orderedBlockIds: ['c2'],
      highlightedBlockIds: ['c2'],
      missingBlockIds: [],
      scrolledBlockId: 'c2',
    });

    const result = await service.answerQuestionAndHighlight('refund deadline');

    expect(answerSpy).toHaveBeenCalledWith('refund deadline');
    expect(highlightSpy).toHaveBeenCalledWith(expect.objectContaining({
      snapshotId: 's1',
    }));
    expect(result.result.snapshotId).toBe('s1');
    expect(result.highlight.highlightedBlockIds).toEqual(['c2']);
  });
});
