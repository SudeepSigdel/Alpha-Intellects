import { describe, expect, test, vi } from 'vitest';

import type { ContentEmbeddingProvider } from '../../src/content/content-embedding';
import { EmbeddingContentRetriever } from '../../src/content/embedding-content-retriever';
import { HybridContentRetriever } from '../../src/content/hybrid-content-retriever';
import type { ContentRetriever } from '../../src/content/content-retriever';
import { defaultContentRetriever as lexicalRetriever } from '../../src/content/lexical-content-retriever';
import { contentRetrievalEvaluationDataset, contentRetrievalEvaluationSnapshot } from '../../src/content/retrieval-evaluation-fixture';
import {
  assertRetrievalEvaluationReport,
  buildRetrievalEvaluationReport,
  formatRetrievalEvaluationCase,
  formatRetrievalEvaluationReport,
  serializeRetrievalEvaluationJsonReport,
} from '../../src/content/retrieval-evaluation-report';
import { CONTENT_RETRIEVAL_BASELINE_ID, evaluateRetrievalRegressionAssertions } from '../../src/content/retrieval-evaluation-baseline';
import { parseRetrievalEvaluationArguments } from '../../src/content/retrieval-evaluation-command';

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

class FakeEmbeddingProvider implements ContentEmbeddingProvider {
  readonly cacheKey = 'fake-embedding:v1';

  constructor(private readonly status: 'ready' | 'unavailable' | 'error' = 'ready') {}

  async initialize(): Promise<void> {
    if (this.status === 'error') {
      throw new Error('embedding initialization failed');
    }
  }

  async dispose(): Promise<void> {
    return undefined;
  }

  getStatus() {
    return this.status;
  }

  getStatusInfo() {
    return {
      status: this.status,
      modelId: this.cacheKey,
      error: this.status === 'error' ? 'embedding initialization failed' : undefined,
    };
  }

  async embed(text: string): Promise<readonly number[]> {
    return vectorFor(text);
  }

  async embedBatch(texts: readonly string[]): Promise<readonly (readonly number[])[]> {
    return texts.map(vectorFor);
  }
}

function createReport(
  provider: ContentEmbeddingProvider,
  lexical: ContentRetriever = lexicalRetriever,
  semantic: ContentRetriever = new EmbeddingContentRetriever(provider),
  hybrid: ContentRetriever = new HybridContentRetriever(lexical, semantic, {
    lexicalWeight: 0.7,
    semanticWeight: 0.3,
    maxCandidates: 5,
  }),
) {
  return buildRetrievalEvaluationReport(contentRetrievalEvaluationDataset, {
    lexical,
    semantic,
    hybrid,
  }, {
    k: 5,
  });
}

describe('retrieval evaluation report', () => {
  test('generates deterministic text and JSON output', async () => {
    const report = await createReport(new FakeEmbeddingProvider('ready'));

    expect(report.dataset).toEqual({
      id: 'content-retrieval-v1',
      cases: 10,
    });
    expect(report.semantic.status).toBe('ready');
    expect(report.fallback.semanticUnavailable).toBe(false);
    expect(() => assertRetrievalEvaluationReport(report)).not.toThrow();
    const regressionAssertions = evaluateRetrievalRegressionAssertions(report);
    expect(regressionAssertions.baselineId).toBe(CONTENT_RETRIEVAL_BASELINE_ID);
    expect(regressionAssertions.passed).toBe(true);

    const text = formatRetrievalEvaluationReport(report);
    const textWithAssertions = formatRetrievalEvaluationReport(report, regressionAssertions);
    const json = serializeRetrievalEvaluationJsonReport(report, regressionAssertions);

    expect(text).toContain('Retrieval Evaluation');
    expect(text).toContain('LEXICAL');
    expect(text).toContain('SEMANTIC');
    expect(text).toContain('HYBRID');
    expect(text).toContain('Fallback');
    expect(textWithAssertions).toContain('Regression Assertions');
    expect(textWithAssertions).toContain('RESULT: PASS');
    expect(formatRetrievalEvaluationReport(report)).toBe(text);
    expect(serializeRetrievalEvaluationJsonReport(report, regressionAssertions)).toBe(json);

    const parsed = JSON.parse(json) as {
      dataset: { id: string; cases: number };
      lexical: { recallAt5: number };
      semantic: { status: string };
      hybrid: { recallAt5: number };
      regressionAssertions: { baselineId: string; passed: boolean };
    };
    expect(parsed.dataset.id).toBe('content-retrieval-v1');
    expect(parsed.dataset.cases).toBe(10);
    expect(parsed.semantic.status).toBe('ready');
    expect(Number.isFinite(parsed.lexical.recallAt5)).toBe(true);
    expect(Number.isFinite(parsed.hybrid.recallAt5)).toBe(true);
    expect(parsed.regressionAssertions.baselineId).toBe(CONTENT_RETRIEVAL_BASELINE_ID);
    expect(parsed.regressionAssertions.passed).toBe(true);
  });

  test('includes verbose per-case diagnostics with block ids and ranks', async () => {
    const report = await createReport(new FakeEmbeddingProvider('ready'));
    const caseText = formatRetrievalEvaluationCase(report.cases[0]);

    expect(caseText).toContain('Case: refund-keyword-01');
    expect(caseText).toContain('Query: "refund deadline"');
    expect(caseText).toContain('Expected:');
    expect(caseText).toContain('Lexical:');
    expect(caseText).toContain('Semantic:');
    expect(caseText).toContain('Hybrid:');
    expect(caseText).toContain('c2');
  });

  test('reports semantic unavailable state without failing the lexical fallback path', async () => {
    const report = await buildRetrievalEvaluationReport(contentRetrievalEvaluationDataset, {
      lexical: lexicalRetriever,
      semantic: new EmbeddingContentRetriever(new FakeEmbeddingProvider('unavailable')),
      hybrid: new HybridContentRetriever(lexicalRetriever, new EmbeddingContentRetriever(new FakeEmbeddingProvider('unavailable')), {
        lexicalWeight: 0.7,
        semanticWeight: 0.3,
        maxCandidates: 5,
      }),
    }, {
      k: 5,
    });

    expect(report.semantic.status).toBe('unavailable');
    expect(report.fallback.semanticUnavailable).toBe(true);
    expect(report.fallback.lexicalFallback).toBe(true);
    expect(formatRetrievalEvaluationReport(report, evaluateRetrievalRegressionAssertions(report))).toContain('semantic unavailable: true');
  });

  test('enforces regression thresholds and invalid block id checks', async () => {
    const badHybrid: ContentRetriever = {
      retrieve: vi.fn(async () => []),
    };
    const badReport = await buildRetrievalEvaluationReport(contentRetrievalEvaluationDataset, {
      lexical: lexicalRetriever,
      semantic: new EmbeddingContentRetriever(new FakeEmbeddingProvider('ready')),
      hybrid: badHybrid,
    }, {
      k: 5,
    });

    expect(() => assertRetrievalEvaluationReport(badReport)).toThrow(/hybrid Recall@K regressed/i);

    const invalidBlockRetriever: ContentRetriever = {
      retrieve: vi.fn(async () => [
        {
          chunk: {
            id: 'chunk-bad',
            blockIds: ['bogus'],
            text: 'Bogus result',
          },
          score: 100,
          matchedTerms: ['bogus'],
        },
      ]),
    };
    const invalidReport = await buildRetrievalEvaluationReport({
      id: 'invalid-blocks',
      cases: [
        {
          id: 'invalid-case',
          query: 'bogus',
          snapshot: contentRetrievalEvaluationSnapshot,
          expectedBlockIds: ['c2'],
        },
      ],
    }, {
      lexical: invalidBlockRetriever,
      semantic: new EmbeddingContentRetriever(new FakeEmbeddingProvider('ready')),
      hybrid: invalidBlockRetriever,
    }, {
      k: 5,
    });

    expect(() => assertRetrievalEvaluationReport(invalidReport)).toThrow(/invalid block IDs/i);
  });

  test('fails baseline regression thresholds when lexical metrics are degraded', async () => {
    const report = await createReport(new FakeEmbeddingProvider('ready'));
    const degradedReport = {
      ...report,
      lexical: {
        ...report.lexical,
        metrics: {
          ...report.lexical.metrics,
          recallAtK: 0.5,
        },
      },
    };

    const assertions = evaluateRetrievalRegressionAssertions(degradedReport);

    expect(assertions.passed).toBe(false);
    expect(assertions.lexicalRecallAt5.passed).toBe(false);
    expect(assertions.lexicalRecallAt5.expected).toBeCloseTo(0.8);
    expect(assertions.lexicalRecallAt5.actual).toBeCloseTo(0.5);
  });

  test('handles empty datasets deterministically', async () => {
    const report = await buildRetrievalEvaluationReport({
      id: 'empty',
      cases: [],
    }, {
      lexical: lexicalRetriever,
      semantic: new EmbeddingContentRetriever(new FakeEmbeddingProvider('ready')),
      hybrid: new HybridContentRetriever(lexicalRetriever, new EmbeddingContentRetriever(new FakeEmbeddingProvider('ready')), {
        lexicalWeight: 0.7,
        semanticWeight: 0.3,
        maxCandidates: 5,
      }),
    }, {
      k: 5,
    });

    expect(report.dataset.cases).toBe(0);
    expect(report.lexical.metrics).toEqual({
      recallAtK: 0,
      precisionAtK: 0,
      mrr: 0,
      hitRate: 0,
    });
    expect(report.semantic.status).toBe('ready');
    expect(report.hybrid.metrics).toEqual({
      recallAtK: 0,
      precisionAtK: 0,
      mrr: 0,
      hitRate: 0,
    });
    expect(formatRetrievalEvaluationReport(report)).toBe(formatRetrievalEvaluationReport(report));
    expect(serializeRetrievalEvaluationJsonReport(report)).toBe(serializeRetrievalEvaluationJsonReport(report));
  });

  test('parses CLI flags deterministically', () => {
    expect(parseRetrievalEvaluationArguments(['--json', '--verbose'])).toEqual({
      json: true,
      verbose: true,
      help: false,
    });
    expect(parseRetrievalEvaluationArguments(['-h'])).toEqual({
      json: false,
      verbose: false,
      help: true,
    });
    expect(() => parseRetrievalEvaluationArguments(['--unknown'])).toThrow(/Unknown option/i);
  });
});
