import { describe, expect, test } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import type { ContentChunk } from '../../src/content/content-chunker';
import {
  EmbeddingContentRetriever,
  type EmbeddingContentRetrieverOptions,
} from '../../src/content/embedding-content-retriever';
import {
  InMemoryContentEmbeddingIndex,
  type ContentEmbeddingProvider,
} from '../../src/content/content-embedding';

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

class KeywordEmbeddingProvider implements ContentEmbeddingProvider {
  async embed(text: string): Promise<readonly number[]> {
    const lower = text.toLowerCase();
    return [
      lower.includes('refund') ? 2 : 0,
      lower.includes('30 days') || lower.includes('deadline') ? 2 : 0,
      lower.includes('shipping') ? 2 : 0,
      lower.includes('cancellation') ? 2 : 0,
      lower.includes('policy') ? 1 : 0,
    ];
  }
}

class PolicyEmbeddingProvider implements ContentEmbeddingProvider {
  async embed(text: string): Promise<readonly number[]> {
    return [text.toLowerCase().includes('policy') ? 1 : 0];
  }
}

class TrackingIndex extends InMemoryContentEmbeddingIndex {
  constructor(provider: ContentEmbeddingProvider, private readonly buildCalls: string[]) {
    super(provider);
  }

  override async build(snapshotId: string, chunksToBuild: readonly ContentChunk[]): Promise<void> {
    this.buildCalls.push(snapshotId);
    await super.build(snapshotId, chunksToBuild);
  }
}

describe('content embedding retrieval', () => {
  test('builds an in-memory embedding index and ranks the closest chunk first', async () => {
    const index = new InMemoryContentEmbeddingIndex(new KeywordEmbeddingProvider());
    await index.build(snapshot.snapshotId, chunks);

    expect(index.snapshotId).toBe('s1');

    const results = await index.search('refund deadline', 3);
    expect(results[0].chunk.id).toBe('chunk-1');
    expect(results[0].score).toBeGreaterThan(0);
  });

  test('returns an empty list for empty or unbuilt indices', async () => {
    const index = new InMemoryContentEmbeddingIndex(new KeywordEmbeddingProvider());

    expect(await index.search('refund')).toEqual([]);

    await index.build('s-empty', []);
    expect(await index.search('refund')).toEqual([]);
  });

  test('keeps document order stable when embedding scores tie', async () => {
    const index = new InMemoryContentEmbeddingIndex(new PolicyEmbeddingProvider());
    await index.build(snapshot.snapshotId, chunks);

    const results = await index.search('policy', 3);
    expect(results.map((entry) => entry.chunk.id)).toEqual(['chunk-1', 'chunk-2', 'chunk-3']);
  });

  test('rebuilds when the snapshot changes and keeps the snapshot association current', async () => {
    const buildCalls: string[] = [];
    const trackingIndexFactory: EmbeddingContentRetrieverOptions['indexFactory'] = (provider) => new TrackingIndex(provider, buildCalls);
    const retriever = new EmbeddingContentRetriever(new KeywordEmbeddingProvider(), {
      indexFactory: trackingIndexFactory,
    });

    const first = await retriever.retrieve({ query: 'refund deadline', limit: 2 }, snapshot, chunks);
    const second = await retriever.retrieve({
      query: 'shipping policy',
      limit: 2,
    }, {
      ...snapshot,
      snapshotId: 's2',
    }, chunks);

    expect(first[0].chunk.id).toBe('chunk-1');
    expect(second[0].chunk.id).toBe('chunk-2');
    expect(buildCalls).toEqual(['s1', 's2']);
  });

  test('falls back safely when embeddings are unavailable', async () => {
    const retriever = new EmbeddingContentRetriever(null);

    await expect(retriever.retrieve({ query: 'refund', limit: 2 }, snapshot, chunks)).resolves.toEqual([]);
  });
});
