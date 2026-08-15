import { describe, expect, test, vi } from 'vitest';

import type { ContentFindResult, PageAnswer, PageSummary } from '../../src/contracts/page-understanding-schema';
import type { ContentHighlightResult } from '../../src/content/content-highlighter';
import type {
  ContentRetrievalStatusView,
  ContentUnderstandingOperations,
} from '../../src/sidepanel/content-understanding-controller';
import { ContentUnderstandingController } from '../../src/sidepanel/content-understanding-controller';

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const summary: PageSummary = {
  version: 1,
  snapshotId: 's1',
  summary: 'The page explains the refund policy and eligibility requirements.',
  keyPoints: [
    'Refund requests must be submitted within 30 days.',
    'Annual subscriptions are eligible for refunds.',
  ],
  sections: [
    {
      title: 'Eligibility',
      summary: 'Annual subscriptions are eligible for refunds.',
    },
  ],
};

const findResult: ContentFindResult = {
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
      reason: 'This block mentions the processing time.',
    },
  ],
};

const answerResult: PageAnswer = {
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
};

const highlightResult: ContentHighlightResult = {
  snapshotId: 's1',
  orderedBlockIds: ['c2', 'c4'],
  highlightedBlockIds: ['c2', 'c4'],
  missingBlockIds: [],
  scrolledBlockId: 'c2',
};

const retrievalStatus: ContentRetrievalStatusView = {
  providerStatus: {
    status: 'ready',
    modelId: 'test-embedding-model',
  },
  mode: 'hybrid',
  message: 'Semantic search active',
};

function createOperations(overrides: Partial<ContentUnderstandingOperations> = {}): ContentUnderstandingOperations {
  return {
    prepareRetrieval: vi.fn(async () => undefined),
    getRetrievalStatus: vi.fn(() => retrievalStatus),
    summarize: vi.fn(async () => summary),
    find: vi.fn(async () => ({
      result: findResult,
      highlight: highlightResult,
      retrievalMode: 'hybrid' as const,
    })),
    answer: vi.fn(async () => ({
      result: answerResult,
      highlight: highlightResult,
      retrievalMode: 'hybrid' as const,
    })),
    highlight: vi.fn(async () => highlightResult),
    ...overrides,
  };
}

describe('ContentUnderstandingController', () => {
  test('summarize updates loading state and stores the returned summary', async () => {
    const pending = deferred<PageSummary>();
    const operations = createOperations({
      summarize: vi.fn(() => pending.promise),
    });
    const controller = new ContentUnderstandingController(operations);
    const observed: string[] = [];

    controller.subscribe((state) => observed.push(state.summary.status));
    const run = controller.summarize();

    expect(controller.getState().summary.status).toBe('loading');

    pending.resolve(summary);
    await run;

    expect(operations.summarize).toHaveBeenCalledTimes(1);
    expect(controller.getState().summary).toMatchObject({
      status: 'success',
      value: summary,
      error: null,
    });
    expect(observed).toContain('loading');
    expect(observed).toContain('success');
  });

  test('find trims the query, calls the operations layer, and stores the result', async () => {
    const operations = createOperations({
      find: vi.fn(async (query: string) => {
        expect(query).toBe('refund deadline');
        return {
          result: findResult,
          highlight: highlightResult,
          retrievalMode: 'hybrid' as const,
        };
      }),
    });
    const controller = new ContentUnderstandingController(operations);
    controller.setQuery('  refund deadline  ');

    await controller.find();

    expect(operations.find).toHaveBeenCalledTimes(1);
    expect(controller.getState().find).toMatchObject({
      status: 'success',
      value: {
        result: findResult,
        highlight: highlightResult,
        retrievalMode: 'hybrid' as const,
      },
      error: null,
    });
    expect(controller.getState().retrieval.message).toBe('Semantic search active');
  });

  test('find updates the retrieval status when lexical fallback is reported', async () => {
    const operations = createOperations({
      getRetrievalStatus: vi.fn(() => ({
        providerStatus: {
          status: 'error' as const,
          modelId: 'test-embedding-model',
          error: 'boom',
        },
        mode: 'lexical' as const,
        message: 'Using keyword search',
      })),
      find: vi.fn(async () => ({
        result: findResult,
        highlight: highlightResult,
        retrievalMode: 'lexical' as const,
      })),
    });
    const controller = new ContentUnderstandingController(operations);

    await controller.find('refund deadline');

    expect(controller.getState().retrieval.message).toBe('Using keyword search');
    expect(controller.getState().find.value?.retrievalMode).toBe('lexical');
  });

  test('answer trims the query, calls the operations layer, and stores the result', async () => {
    const operations = createOperations({
      answer: vi.fn(async (query: string) => {
        expect(query).toBe('refund deadline');
        return {
          result: answerResult,
          highlight: highlightResult,
          retrievalMode: 'hybrid' as const,
        };
      }),
    });
    const controller = new ContentUnderstandingController(operations);
    controller.setAnswerQuery('  refund deadline  ');

    await controller.answer();

    expect(operations.answer).toHaveBeenCalledTimes(1);
    expect(controller.getState().answer).toMatchObject({
      status: 'success',
      value: {
        result: answerResult,
        highlight: highlightResult,
        retrievalMode: 'hybrid' as const,
      },
      error: null,
    });
    expect(controller.getState().retrieval.message).toBe('Semantic search active');
  });

  test('find rejects empty queries without calling the operations layer', async () => {
    const operations = createOperations();
    const controller = new ContentUnderstandingController(operations);

    await controller.find('   ');

    expect(operations.find).not.toHaveBeenCalled();
    expect(controller.getState().find).toMatchObject({
      status: 'error',
      error: 'Enter a content search query.',
    });
  });

  test('answer rejects empty queries without calling the operations layer', async () => {
    const operations = createOperations();
    const controller = new ContentUnderstandingController(operations);

    await controller.answer('   ');

    expect(operations.answer).not.toHaveBeenCalled();
    expect(controller.getState().answer).toMatchObject({
      status: 'error',
      error: 'Enter a page question.',
    });
  });

  test('find preserves the previous result when a later search fails', async () => {
    const operations = createOperations({
      find: vi.fn()
        .mockResolvedValueOnce({ result: findResult, highlight: highlightResult, retrievalMode: 'hybrid' as const })
        .mockRejectedValueOnce(new Error('Content result snapshot does not match current snapshot.')),
    });
    const controller = new ContentUnderstandingController(operations);

    await controller.find('refund policy');
    await controller.find('cancellation policy');

    expect(controller.getState().find.value).toEqual({
      result: findResult,
      highlight: highlightResult,
      retrievalMode: 'hybrid' as const,
    });
    expect(controller.getState().find.error).toContain('does not match current snapshot');
    expect(operations.find).toHaveBeenCalledTimes(2);
  });

  test('answer preserves the previous result when a later question fails', async () => {
    const operations = createOperations({
      answer: vi.fn()
        .mockResolvedValueOnce({ result: answerResult, highlight: highlightResult, retrievalMode: 'hybrid' as const })
        .mockRejectedValueOnce(new Error('Content result snapshot does not match current snapshot.')),
    });
    const controller = new ContentUnderstandingController(operations);

    await controller.answer('refund policy');
    await controller.answer('cancellation policy');

    expect(controller.getState().answer.value).toEqual({
      result: answerResult,
      highlight: highlightResult,
      retrievalMode: 'hybrid' as const,
    });
    expect(controller.getState().answer.error).toContain('does not match current snapshot');
    expect(operations.answer).toHaveBeenCalledTimes(2);
  });

  test('repeated searches replace the visible result with the latest response', async () => {
    const operations = createOperations({
      find: vi.fn()
        .mockResolvedValueOnce({
          result: findResult,
          highlight: highlightResult,
          retrievalMode: 'hybrid' as const,
        })
        .mockResolvedValueOnce({
          result: {
            version: 1,
            snapshotId: 's1',
            matches: [
              {
                blockId: 'c4',
                relevance: 'high',
                reason: 'A later result.',
              },
            ],
          },
          highlight: {
            snapshotId: 's1',
            orderedBlockIds: ['c4'],
            highlightedBlockIds: ['c4'],
            missingBlockIds: [],
            scrolledBlockId: 'c4',
          },
          retrievalMode: 'hybrid' as const,
        }),
    });
    const controller = new ContentUnderstandingController(operations);

    await controller.find('refund');
    await controller.find('cancellation');

    expect(controller.getState().find.value?.result.matches).toEqual([
      {
        blockId: 'c4',
        relevance: 'high',
        reason: 'A later result.',
      },
    ]);
  });

  test('jumpToSource calls the highlight operation for the current answer', async () => {
    const highlight = vi.fn(async () => highlightResult);
    const operations = createOperations({ highlight });
    const controller = new ContentUnderstandingController(operations);

    await controller.answer('refund');
    await controller.jumpToSource('c2');

    expect(highlight).toHaveBeenCalledWith(['c2'], 's1');
  });

  test('summary and find states remain independent when both actions are used', async () => {
    const operations = createOperations();
    const controller = new ContentUnderstandingController(operations);

    await controller.summarize();
    await controller.find('refund deadline');

    expect(controller.getState().summary.value).toEqual(summary);
    expect(controller.getState().find.value?.result).toEqual(findResult);
  });

  test('summary, find, and answer states remain independent when all actions are used', async () => {
    const operations = createOperations();
    const controller = new ContentUnderstandingController(operations);

    await controller.summarize();
    await controller.find('refund deadline');
    await controller.answer('refund deadline');

    expect(controller.getState().summary.value).toEqual(summary);
    expect(controller.getState().find.value?.result).toEqual(findResult);
    expect(controller.getState().answer.value?.result).toEqual(answerResult);
  });
});
