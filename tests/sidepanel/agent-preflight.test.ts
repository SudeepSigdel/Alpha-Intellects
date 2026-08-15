import { describe, expect, test, vi } from 'vitest';

import type { PageSummary } from '../../src/contracts/page-understanding-schema';
import type { ContentUnderstandingOperations } from '../../src/sidepanel/content-understanding-controller';
import type { ContentAnswerRunResult, ContentUnderstandingRunResult } from '../../src/sidepanel/content-understanding-controller';
import { prepareAgentTask } from '../../src/sidepanel/agent-preflight';

function createOperations(overrides: Partial<ContentUnderstandingOperations> = {}): ContentUnderstandingOperations {
  return {
    prepareRetrieval: vi.fn(async () => undefined),
    getRetrievalStatus: vi.fn(() => ({
      providerStatus: { status: 'ready' as const, modelId: 'test-model' },
      mode: 'hybrid' as const,
      message: 'Semantic search active',
    })),
    summarize: vi.fn(async (): Promise<PageSummary> => ({
      version: 1,
      snapshotId: 'content-1',
      summary: 'The page explains the refund policy.',
      keyPoints: ['Refund requests must be submitted within 30 days.'],
    })),
    find: vi.fn(async (): Promise<ContentUnderstandingRunResult> => ({
      result: {
        version: 1,
        snapshotId: 'content-1',
        matches: [
          {
            blockId: 'c2',
            relevance: 'high',
            reason: 'This block directly states the refund request period.',
          },
        ],
      },
      highlight: {
        snapshotId: 'content-1',
        orderedBlockIds: ['c2'],
        highlightedBlockIds: ['c2'],
        missingBlockIds: [],
        scrolledBlockId: 'c2',
      },
      retrievalMode: 'hybrid' as const,
    })),
    answer: vi.fn(async (query: string): Promise<ContentAnswerRunResult> => ({
      result: {
        version: 1,
        snapshotId: 'content-1',
        answer: query.toLowerCase().includes('available')
          ? 'Yes. Refunds are available within 30 days.'
          : 'I could not find enough information on this page to answer that.',
        evidence: query.toLowerCase().includes('available')
          ? [
              {
                blockId: 'c2',
                relevance: 'high' as const,
                reason: 'This block directly states the refund request period.',
              },
            ]
          : [],
        status: query.toLowerCase().includes('available') ? undefined : ('insufficient_evidence' as const),
      },
      highlight: {
        snapshotId: 'content-1',
        orderedBlockIds: ['c2'],
        highlightedBlockIds: ['c2'],
        missingBlockIds: [],
        scrolledBlockId: 'c2',
      },
      retrievalMode: 'hybrid' as const,
    })),
    highlight: vi.fn(async () => ({
      snapshotId: 'content-1',
      orderedBlockIds: ['c2'],
      highlightedBlockIds: ['c2'],
      missingBlockIds: [],
      scrolledBlockId: 'c2',
    })),
    ...overrides,
  };
}

describe('prepareAgentTask', () => {
  test('runs the content subsystem for content-only tasks', async () => {
    const contentOps = createOperations();
    const result = await prepareAgentTask('Summarize this page.', { contentOps });

    expect(result.status).toBe('content');
    expect(result.contentResult?.task).toBe('SUMMARIZE');
    expect(contentOps.summarize).toHaveBeenCalledTimes(1);
    expect(contentOps.answer).not.toHaveBeenCalled();
  });

  test('retrieves page evidence and allows a mixed task to proceed when the condition is supported', async () => {
    const contentOps = createOperations();
    const result = await prepareAgentTask('Find the refund policy. If refunds are available within 30 days, open the refund form.', { contentOps });

    expect(result.status).toBe('browser');
    expect(result.browserGoal.toLowerCase()).toContain('open the refund form');
    expect(result.contentResult?.task).toBe('FIND_CONTENT');
    expect(result.decisionResult?.result.status).toBeUndefined();
    expect(contentOps.find).toHaveBeenCalledTimes(1);
    expect(contentOps.answer).toHaveBeenCalledTimes(1);
  });

  test('blocks a mixed task when the page does not provide enough evidence', async () => {
    const contentOps = createOperations({
      answer: vi.fn(async (): Promise<ContentAnswerRunResult> => ({
        result: {
          version: 1,
          snapshotId: 'content-1',
          answer: "I couldn't find enough information on this page to answer that.",
          evidence: [],
          status: 'insufficient_evidence' as const,
        },
        highlight: {
          snapshotId: 'content-1',
          orderedBlockIds: [],
          highlightedBlockIds: [],
          missingBlockIds: [],
        },
        retrievalMode: 'none' as const,
      })),
    });

    const result = await prepareAgentTask('Find the refund policy. If refunds are available within 30 days, open the refund form.', { contentOps });

    expect(result.status).toBe('blocked');
    expect(result.blockedCode).toBe('INSUFFICIENT_EVIDENCE');
    expect(result.blockedReason).toContain('enough evidence');
  });
});
