import { describe, expect, test, vi } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import type { ContentChunk } from '../../src/content/content-chunker';
import type { ContentRetriever, RetrievedContentChunk } from '../../src/content/content-retriever';
import { HybridContentRetriever } from '../../src/content/hybrid-content-retriever';

const snapshot: PageContentSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/refunds',
  title: 'Refund Policy',
  blocks: [],
};

const chunks: readonly ContentChunk[] = [
  { id: 'chunk-1', blockIds: ['c1'], text: 'Refund Policy', heading: 'Refund Policy', headingBlockId: 'c1' },
  { id: 'chunk-2', blockIds: ['c2'], text: 'Shipping Policy', heading: 'Shipping Policy', headingBlockId: 'c2' },
  { id: 'chunk-3', blockIds: ['c3'], text: 'Cancellation Policy', heading: 'Cancellation Policy', headingBlockId: 'c3' },
];

function createRetriever(results: readonly RetrievedContentChunk[], asyncMode = false): ContentRetriever {
  const retrieve = vi.fn((...args: Parameters<ContentRetriever['retrieve']>) => {
    void args;
    return results;
  });
  if (asyncMode) {
    return {
      retrieve: async (...args: Parameters<ContentRetriever['retrieve']>) => retrieve(...args),
    };
  }

  return {
    retrieve,
  };
}

describe('HybridContentRetriever', () => {
  test('returns lexical-only results when semantic retrieval is empty', async () => {
    const lexical = createRetriever([
      {
        chunk: chunks[0],
        score: 100,
        matchedTerms: ['refund'],
        retrievalSource: 'lexical',
      },
    ]);
    const semantic = createRetriever([]);
    const retriever = new HybridContentRetriever(lexical, semantic, {
      lexicalWeight: 1,
      semanticWeight: 1,
      maxCandidates: 5,
    });

    const results = await retriever.retrieve({ query: 'refund', limit: 5 }, snapshot, chunks);
    expect(results).toHaveLength(1);
    expect(results[0].chunk.id).toBe('chunk-1');
    expect(results[0].retrievalSource).toBe('lexical');
    expect(retriever.getDiagnostics()).toMatchObject({
      mode: 'lexical',
      fallbackUsed: false,
    });
  });

  test('returns semantic-only results when lexical retrieval is empty', async () => {
    const lexical = createRetriever([]);
    const semantic = createRetriever([
      {
        chunk: chunks[1],
        score: 100,
        matchedTerms: [],
        retrievalSource: 'embedding',
      },
    ], true);
    const retriever = new HybridContentRetriever(lexical, semantic, {
      lexicalWeight: 1,
      semanticWeight: 1,
      maxCandidates: 5,
    });

    const results = await retriever.retrieve({ query: 'shipping', limit: 5 }, snapshot, chunks);
    expect(results).toHaveLength(1);
    expect(results[0].chunk.id).toBe('chunk-2');
    expect(results[0].retrievalSource).toBe('embedding');
    expect(retriever.getDiagnostics()).toMatchObject({
      mode: 'hybrid',
    });
  });

  test('combines lexical and semantic scores and respects weight changes', async () => {
    const lexical = createRetriever([
      { chunk: chunks[0], score: 100, matchedTerms: ['refund'], retrievalSource: 'lexical' },
      { chunk: chunks[1], score: 60, matchedTerms: ['policy'], retrievalSource: 'lexical' },
    ]);
    const semantic = createRetriever([
      { chunk: chunks[1], score: 100, matchedTerms: [], retrievalSource: 'embedding' },
    ]);
    const semanticWeighted = new HybridContentRetriever(lexical, semantic, {
      lexicalWeight: 0.2,
      semanticWeight: 0.8,
      maxCandidates: 5,
    });

    const lexicalWeighted = new HybridContentRetriever(lexical, semantic, {
      lexicalWeight: 0.8,
      semanticWeight: 0.2,
      maxCandidates: 5,
    });

    const semanticFirst = await semanticWeighted.retrieve({ query: 'policy', limit: 5 }, snapshot, chunks);
    const lexicalFirst = await lexicalWeighted.retrieve({ query: 'policy', limit: 5 }, snapshot, chunks);

    expect(semanticFirst[0].chunk.id).toBe('chunk-2');
    expect(lexicalFirst[0].chunk.id).toBe('chunk-1');
  });

  test('returns results in deterministic document order when scores tie', async () => {
    const lexical = createRetriever([
      { chunk: chunks[2], score: 100, matchedTerms: ['policy'], retrievalSource: 'lexical' },
      { chunk: chunks[0], score: 100, matchedTerms: ['policy'], retrievalSource: 'lexical' },
    ]);
    const semantic = createRetriever([]);
    const retriever = new HybridContentRetriever(lexical, semantic, {
      lexicalWeight: 1,
      semanticWeight: 1,
      maxCandidates: 5,
    });

    const results = await retriever.retrieve({ query: 'policy', limit: 5 }, snapshot, chunks);
    expect(results.map((entry) => entry.chunk.id)).toEqual(['chunk-1', 'chunk-3']);
  });

  test('returns an empty list when both retrievers are empty', async () => {
    const retriever = new HybridContentRetriever(createRetriever([]), createRetriever([]), {
      lexicalWeight: 1,
      semanticWeight: 1,
      maxCandidates: 5,
    });

    expect(await retriever.retrieve({ query: 'nothing', limit: 5 }, snapshot, chunks)).toEqual([]);
  });

  test('falls back to lexical results when semantic retrieval fails', async () => {
    const lexical = createRetriever([
      { chunk: chunks[0], score: 100, matchedTerms: ['refund'], retrievalSource: 'lexical' },
    ]);
    const semantic: ContentRetriever = {
      retrieve: vi.fn(async () => {
        throw new Error('semantic unavailable');
      }),
    };
    const retriever = new HybridContentRetriever(lexical, semantic, {
      lexicalWeight: 1,
      semanticWeight: 1,
      maxCandidates: 5,
    });

    const results = await retriever.retrieve({ query: 'refund', limit: 5 }, snapshot, chunks);

    expect(results).toHaveLength(1);
    expect(results[0].chunk.id).toBe('chunk-1');
    expect(retriever.getDiagnostics()?.fallbackUsed).toBe(true);
    expect(retriever.getDiagnostics()?.mode).toBe('lexical');
  });
});
