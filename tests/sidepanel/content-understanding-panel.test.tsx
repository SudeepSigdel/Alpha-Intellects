import { describe, expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import type { ContentUnderstandingState } from '../../src/sidepanel/content-understanding-controller';
import { ContentUnderstandingPanelView } from '../../src/sidepanel/ContentUnderstandingPanel';

const baseState: ContentUnderstandingState = {
  query: '',
  answerQuery: '',
  retrieval: {
    providerStatus: {
      status: 'ready',
      modelId: 'test-embedding-model',
    },
    mode: 'hybrid',
    message: 'Semantic search active',
  },
  summary: {
    status: 'idle',
    value: null,
    error: null,
  },
  find: {
    status: 'idle',
    value: null,
    error: null,
  },
  answer: {
    status: 'idle',
    value: null,
    error: null,
  },
};

function render(state: ContentUnderstandingState): string {
  return renderToStaticMarkup(
    <ContentUnderstandingPanelView
      state={state}
      onQueryChange={() => undefined}
      onAnswerQueryChange={() => undefined}
      onSummarize={() => undefined}
      onFind={() => undefined}
      onAsk={() => undefined}
      onJumpToSource={() => undefined}
    />,
  );
}

describe('ContentUnderstandingPanelView', () => {
  test('renders loading states for summarize, find, and ask', () => {
    const markup = render({
      ...baseState,
      retrieval: {
        providerStatus: {
          status: 'loading',
          modelId: 'test-embedding-model',
        },
        mode: 'none',
        message: 'Preparing semantic search…',
      },
      summary: {
        status: 'loading',
        value: null,
        error: null,
      },
      find: {
        status: 'loading',
        value: null,
        error: null,
      },
      answer: {
        status: 'loading',
        value: null,
        error: null,
      },
    });

    expect(markup).toContain('Summarizing\u2026');
    expect(markup).toContain('Finding\u2026');
    expect(markup).toContain('Answering\u2026');
    expect(markup).toContain('animate-pulse');
    expect(markup).toContain('Preparing semantic search');
  });

  test('renders fallback and unavailable retrieval status text', () => {
    const fallbackMarkup = render({
      ...baseState,
      retrieval: {
        providerStatus: {
          status: 'ready',
          modelId: 'test-embedding-model',
        },
        mode: 'lexical',
        message: 'Using keyword search',
      },
    });

    expect(fallbackMarkup).toContain('Using keyword search');

    const errorMarkup = render({
      ...baseState,
      retrieval: {
        providerStatus: {
          status: 'error',
          modelId: 'test-embedding-model',
          error: 'boom',
        },
        mode: 'lexical',
        message: 'Using keyword search',
      },
    });

    expect(errorMarkup).toContain('Using keyword search');

    const unavailableMarkup = render({
      ...baseState,
      retrieval: {
        providerStatus: {
          status: 'unavailable',
          modelId: 'test-embedding-model',
        },
        mode: 'none',
        message: 'Semantic search unavailable',
      },
    });

    expect(unavailableMarkup).toContain('Semantic search unavailable');
  });

  test('renders a summary result with key points and sections', () => {
    const markup = render({
      ...baseState,
      summary: {
        status: 'success',
        error: null,
        value: {
          version: 1,
          snapshotId: 's1',
          summary: 'The page explains the refund policy.',
          keyPoints: [
            'Refund requests must be submitted within 30 days.',
            'Annual subscriptions are eligible for refunds.',
          ],
          sections: [
            {
              title: 'Eligibility',
              summary: 'Annual subscriptions are eligible.',
            },
          ],
        },
      },
    });

    expect(markup).toContain('The page explains the refund policy.');
    expect(markup).toContain('Refund requests must be submitted within 30 days.');
    expect(markup).toContain('Eligibility');
    expect(markup).toContain('Annual subscriptions are eligible.');
  });

  test('renders a find result with relevance, reason, and preserved block ids', () => {
    const markup = render({
      ...baseState,
      query: 'refund deadline',
      find: {
        status: 'success',
        error: null,
        value: {
          result: {
            version: 1,
            snapshotId: 's1',
            matches: [
              {
                blockId: 'c2',
                relevance: 'high',
                reason: 'This block directly states the refund request period.',
              },
            ],
          },
          retrievalMode: 'hybrid' as const,
          highlight: {
            snapshotId: 's1',
            orderedBlockIds: ['c2'],
            highlightedBlockIds: ['c2'],
            missingBlockIds: [],
            scrolledBlockId: 'c2',
          },
        },
      },
    });

    expect(markup).toContain('This block directly states the refund request period.');
    expect(markup).toContain('HIGH');
    expect(markup).toContain('data-block-id="c2"');
    expect(markup).toContain('Highlighted the best matching content block on the live page.');
    expect(markup).toContain('Retrieval: Semantic');
  });

  test('renders an answer result with evidence and jump-to-source controls', () => {
    const markup = render({
      ...baseState,
      answerQuery: 'What is the refund deadline?',
      answer: {
        status: 'success',
        error: null,
        value: {
          result: {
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
          },
          retrievalMode: 'hybrid' as const,
          highlight: {
            snapshotId: 's1',
            orderedBlockIds: ['c2'],
            highlightedBlockIds: ['c2'],
            missingBlockIds: [],
            scrolledBlockId: 'c2',
          },
        },
      },
    });

    expect(markup).toContain('You can request a refund within 30 days of purchase.');
    expect(markup).toContain('Sources');
    expect(markup).toContain('Jump to c2');
    expect(markup).toContain('This block directly states the refund request period.');
    expect(markup).toContain('Retrieval: Semantic');
  });

  test('renders no-result, insufficient-evidence, and validation error states', () => {
    const noResults = render({
      ...baseState,
      query: 'cancellation',
      find: {
        status: 'success',
        error: null,
        value: {
          result: {
            version: 1,
            snapshotId: 's1',
            matches: [],
          },
          retrievalMode: 'lexical' as const,
          highlight: {
            snapshotId: 's1',
            orderedBlockIds: [],
            highlightedBlockIds: [],
            missingBlockIds: [],
          },
        },
      },
    });

    expect(noResults).toContain('No relevant content blocks were found on this page.');

    const insufficient = render({
      ...baseState,
      answerQuery: 'What is the refund deadline?',
      answer: {
        status: 'success',
        error: null,
        value: {
          result: {
            version: 1,
            snapshotId: 's1',
            answer: "I couldn't find enough information on this page to answer that.",
            evidence: [],
            status: 'insufficient_evidence',
          },
          retrievalMode: 'lexical' as const,
          highlight: {
            snapshotId: 's1',
            orderedBlockIds: [],
            highlightedBlockIds: [],
            missingBlockIds: [],
          },
        },
      },
    });

    expect(insufficient).toContain('I could not find enough information on this page to answer confidently.');
    expect(insufficient).toContain('No supporting sources were selected for this answer.');

    const errorMarkup = render({
      ...baseState,
      summary: {
        status: 'error',
        value: null,
        error: 'Could not extract page content snapshot.',
      },
    });

    expect(errorMarkup).toContain('Could not extract page content snapshot.');
  });
});
