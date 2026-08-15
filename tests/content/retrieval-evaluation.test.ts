import { describe, expect, test, vi } from 'vitest';

import { contentRetrievalEvaluationDataset } from '../helpers/content-retrieval-evaluation-fixture';
import { defaultContentRetriever as lexicalRetriever } from '../../src/content/lexical-content-retriever';
import { EmbeddingContentRetriever } from '../../src/content/embedding-content-retriever';
import { HybridContentRetriever } from '../../src/content/hybrid-content-retriever';
import type { ContentEmbeddingProvider } from '../../src/content/content-embedding';
import { runContentRetrievalEvaluation } from '../../src/content/retrieval-evaluation';

function has(text: string, needles: readonly string[]): boolean {
  return needles.some((needle) => text.includes(needle));
}

function vectorFor(text: string): number[] {
  const normalized = text.toLowerCase();
  return [
    has(normalized, ['refund', 'reimbursement', 'money back', 'return']) ? 1 : 0,
    has(normalized, ['cancel', 'cancellation', 'terminate']) ? 1 : 0,
    has(normalized, ['pricing', 'price', 'cost', 'plan']) ? 1 : 0,
    has(normalized, ['support', 'help', 'available']) ? 1 : 0,
    has(normalized, ['shipping', 'delivery', 'arrival']) ? 1 : 0,
  ];
}

class FakeSemanticProvider implements ContentEmbeddingProvider {
  readonly cacheKey = 'fake-embedding:v1';
  readonly initialize = vi.fn(async () => undefined);
  readonly dispose = vi.fn(async () => undefined);
  readonly getStatusInfo = vi.fn(() => ({
    status: 'ready' as const,
    modelId: 'fake-embedding:v1',
  }));
  readonly embed = vi.fn(async (text: string) => vectorFor(text));
  readonly embedBatch = vi.fn(async (texts: readonly string[]) => texts.map(vectorFor));
}

describe('retrieval evaluation', () => {
  test('compares lexical, semantic, and hybrid retrieval deterministically', async () => {
    const provider = new FakeSemanticProvider();
    const semanticRetriever = new EmbeddingContentRetriever(provider);
    const hybridRetriever = new HybridContentRetriever(lexicalRetriever, semanticRetriever, {
      lexicalWeight: 0.5,
      semanticWeight: 0.5,
      maxCandidates: 5,
    });

    const result = await runContentRetrievalEvaluation(contentRetrievalEvaluationDataset, {
      lexical: lexicalRetriever,
      semantic: semanticRetriever,
      hybrid: hybridRetriever,
    }, {
      k: 5,
    });

    expect(result.dataset).toBe('content-retrieval-v1');
    expect(result.cases).toBe(10);
    expect(Number.isFinite(result.lexical.recallAtK)).toBe(true);
    expect(Number.isFinite(result.semantic.recallAtK)).toBe(true);
    expect(Number.isFinite(result.hybrid.recallAtK)).toBe(true);
    expect(result.semantic.recallAtK).toBeGreaterThanOrEqual(result.lexical.recallAtK);
    expect(result.hybrid.recallAtK).toBeGreaterThanOrEqual(result.lexical.recallAtK);
    expect(result.hybrid.hitRate).toBeGreaterThanOrEqual(result.lexical.hitRate);
    expect(provider.embedBatch).toHaveBeenCalled();
  });

  test('supports deterministic metric aggregation on empty datasets', async () => {
    const provider = new FakeSemanticProvider();
    const semanticRetriever = new EmbeddingContentRetriever(provider);
    const hybridRetriever = new HybridContentRetriever(lexicalRetriever, semanticRetriever, {
      lexicalWeight: 0.5,
      semanticWeight: 0.5,
      maxCandidates: 5,
    });

    const result = await runContentRetrievalEvaluation({
      id: 'empty',
      cases: [],
    }, {
      lexical: lexicalRetriever,
      semantic: semanticRetriever,
      hybrid: hybridRetriever,
    });

    expect(result).toEqual({
      dataset: 'empty',
      cases: 0,
      lexical: {
        recallAtK: 0,
        precisionAtK: 0,
        mrr: 0,
        hitRate: 0,
      },
      semantic: {
        recallAtK: 0,
        precisionAtK: 0,
        mrr: 0,
        hitRate: 0,
      },
      hybrid: {
        recallAtK: 0,
        precisionAtK: 0,
        mrr: 0,
        hitRate: 0,
      },
    });
  });

  test('supports deterministic hybrid weight experiments', async () => {
    const provider = new FakeSemanticProvider();
    const semanticRetriever = new EmbeddingContentRetriever(provider);
    const weights = [
      { lexicalWeight: 0.75, semanticWeight: 0.25 },
      { lexicalWeight: 0.5, semanticWeight: 0.5 },
      { lexicalWeight: 0.25, semanticWeight: 0.75 },
    ] as const;

    const outputs = await Promise.all(weights.map((weight) => runContentRetrievalEvaluation(contentRetrievalEvaluationDataset, {
      lexical: lexicalRetriever,
      semantic: semanticRetriever,
      hybrid: new HybridContentRetriever(lexicalRetriever, semanticRetriever, {
        ...weight,
        maxCandidates: 5,
      }),
    })));

    expect(outputs).toHaveLength(3);
    for (const output of outputs) {
      expect(output.hybrid.recallAtK).toBeGreaterThanOrEqual(0);
      expect(output.hybrid.recallAtK).toBeLessThanOrEqual(1);
    }
  });
});
