import { describe, expect, test, vi } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import type { ContentChunk } from '../../src/content/content-chunker';
import {
  EmbeddingContentRetriever,
  type EmbeddingContentRetrieverOptions,
} from '../../src/content/embedding-content-retriever';
import type { ContentEmbeddingProvider } from '../../src/content/content-embedding';

const snapshot: PageContentSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/refunds',
  title: 'Refund Policy',
  blocks: [],
};

const chunks: readonly ContentChunk[] = [
  {
    id: 'chunk-1',
    blockIds: ['c1', 'c2'],
    text: 'Refund Policy Customers may request a refund within 30 days.',
    heading: 'Refund Policy',
    headingBlockId: 'c1',
  },
  {
    id: 'chunk-2',
    blockIds: ['c3', 'c4'],
    text: 'Shipping Policy Shipping takes 5 to 7 business days.',
    heading: 'Shipping Policy',
    headingBlockId: 'c3',
  },
  {
    id: 'chunk-3',
    blockIds: ['c5', 'c6'],
    text: 'Cancellation Policy Contact support to cancel.',
    heading: 'Cancellation Policy',
    headingBlockId: 'c5',
  },
];

function vectorFor(text: string): number[] {
  const normalized = text.toLowerCase();
  return [
    normalized.includes('refund') || normalized.includes('deadline') ? 1 : 0,
    normalized.includes('shipping') ? 1 : 0,
    normalized.includes('cancel') ? 1 : 0,
    normalized.includes('policy') ? 1 : 0,
  ];
}

class FakeEmbeddingProvider implements ContentEmbeddingProvider {
  constructor(
    public cacheKey = 'embedding-model:v1',
    private readonly failOnInitialize = false,
    private readonly failOnEmbed = false,
  ) {}

  readonly initialize = vi.fn(async () => {
    if (this.failOnInitialize) {
      throw new Error('embedding init failed');
    }
  });

  readonly embed = vi.fn(async (text: string) => {
    if (this.failOnEmbed) {
      throw new Error('embedding failed');
    }
    return vectorFor(text);
  });

  readonly embedBatch = vi.fn(async (texts: readonly string[]) => {
    if (this.failOnEmbed) {
      throw new Error('embedding failed');
    }
    return texts.map(vectorFor);
  });
}

function createRetriever(provider: ContentEmbeddingProvider): EmbeddingContentRetriever {
  const options: EmbeddingContentRetrieverOptions = {};
  return new EmbeddingContentRetriever(provider, options);
}

describe('EmbeddingContentRetriever', () => {
  test('returns semantic matches in deterministic rank order', async () => {
    const provider = new FakeEmbeddingProvider();
    const retriever = createRetriever(provider);

    const results = await retriever.retrieve({ query: 'refund deadline', limit: 3 }, snapshot, chunks);

    expect(results[0].chunk.id).toBe('chunk-1');
    expect(results[0].retrievalSource).toBe('embedding');
    expect(provider.embedBatch).toHaveBeenCalledOnce();
  });

  test('returns an empty list for irrelevant candidates or empty input', async () => {
    const provider = new FakeEmbeddingProvider();
    const retriever = createRetriever(provider);

    await expect(retriever.retrieve({ query: 'zebra', limit: 3 }, snapshot, chunks)).resolves.toEqual([]);
    await expect(retriever.retrieve({ query: '   ', limit: 3 }, snapshot, chunks)).resolves.toEqual([]);
    await expect(retriever.retrieve({ query: 'refund', limit: 3 }, { ...snapshot, blocks: [] }, [])).resolves.toEqual([]);
  });

  test('keeps document order stable when semantic scores tie', async () => {
    const provider = new FakeEmbeddingProvider();
    const retriever = createRetriever(provider);

    const tied = await retriever.retrieve({ query: 'policy', limit: 3 }, snapshot, chunks);

    expect(tied.map((entry) => entry.chunk.id)).toEqual(['chunk-1', 'chunk-2', 'chunk-3']);
  });

  test('reuses the cached snapshot index for repeated queries and rebuilds on snapshot or model changes', async () => {
    const provider = new FakeEmbeddingProvider();
    const retriever = createRetriever(provider);

    await retriever.retrieve({ query: 'refund deadline', limit: 2 }, snapshot, chunks);
    await retriever.retrieve({ query: 'shipping policy', limit: 2 }, snapshot, chunks);

    expect(provider.embedBatch).toHaveBeenCalledOnce();

    await retriever.retrieve({ query: 'shipping policy', limit: 2 }, { ...snapshot, snapshotId: 's2' }, chunks);
    expect(provider.embedBatch).toHaveBeenCalledTimes(2);

    provider.cacheKey = 'embedding-model:v2';
    await retriever.retrieve({ query: 'refund deadline', limit: 2 }, snapshot, chunks);
    expect(provider.embedBatch).toHaveBeenCalledTimes(3);
  });

  test('falls back safely when the provider fails or is unavailable', async () => {
    const failingRetriever = createRetriever(new FakeEmbeddingProvider('embedding-model:v1', false, true));
    await expect(failingRetriever.retrieve({ query: 'refund', limit: 2 }, snapshot, chunks)).resolves.toEqual([]);
    expect(failingRetriever.getDiagnostics()?.status).toBe('error');

    const unavailableRetriever = new EmbeddingContentRetriever(null);
    await expect(unavailableRetriever.retrieve({ query: 'refund', limit: 2 }, snapshot, chunks)).resolves.toEqual([]);

    const loadingProvider: ContentEmbeddingProvider = {
      getStatusInfo: () => ({
        status: 'loading',
        modelId: 'embedding-model:v1',
      }),
      embed: vi.fn(async () => [1, 0, 0, 0]),
      embedBatch: vi.fn(async () => [[1, 0, 0, 0]]),
    };
    const loadingRetriever = createRetriever(loadingProvider);
    await expect(loadingRetriever.retrieve({ query: 'refund', limit: 2 }, snapshot, chunks)).resolves.toEqual([]);
    expect(loadingRetriever.getDiagnostics()?.status).toBe('loading');
  });
});
