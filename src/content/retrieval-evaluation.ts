import type { PageContentSnapshot } from '../contracts/page-content-schema';
import { defaultContentChunker, type ContentChunker } from './content-chunker';
import type { ContentRetriever, RetrievedContentChunk } from './content-retriever';

export interface ContentRetrievalEvaluationCase {
  id: string;
  query: string;
  snapshot: PageContentSnapshot;
  expectedBlockIds: readonly string[];
  expectedOrdering?: readonly string[];
}

export interface ContentRetrievalEvaluationDataset {
  id: string;
  cases: readonly ContentRetrievalEvaluationCase[];
}

export interface RetrievalMetrics {
  recallAtK: number;
  precisionAtK: number;
  mrr: number;
  hitRate: number;
}

export interface ContentRetrievalCaseEvaluation {
  caseId: string;
  query: string;
  expectedBlockIds: readonly string[];
  predictedBlockIds: readonly string[];
  invalidBlockIds: readonly string[];
  firstRelevantRank: number | null;
  hit: boolean;
  topResults: readonly RetrievedContentChunk[];
}

export interface ContentRetrievalMethodEvaluation {
  metrics: RetrievalMetrics;
  cases: readonly ContentRetrievalCaseEvaluation[];
}

export interface ContentRetrievalEvaluationResult {
  dataset: string;
  cases: number;
  lexical: RetrievalMetrics;
  semantic: RetrievalMetrics;
  hybrid: RetrievalMetrics;
}

export interface ContentRetrievalEvaluationRetrievers {
  lexical: ContentRetriever;
  semantic: ContentRetriever;
  hybrid: ContentRetriever;
}

export interface ContentRetrievalEvaluationOptions {
  k?: number;
  chunker?: ContentChunker;
}

interface CaseOutcome {
  recallAtK: number;
  precisionAtK: number;
  mrr: number;
  hitRate: number;
}

function normalizeK(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 5;
  }

  return Math.max(1, Math.trunc(value));
}

function uniqueStrings(values: readonly string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) === index);
}

function collectPredictedBlockIds(results: readonly RetrievedContentChunk[], k: number): string[] {
  const blockIds: string[] = [];
  const seen = new Set<string>();

  for (const entry of results.slice(0, k)) {
    for (const blockId of entry.chunk.blockIds) {
      if (seen.has(blockId)) {
        continue;
      }
      seen.add(blockId);
      blockIds.push(blockId);
    }
  }

  return blockIds;
}

function evaluateCase(
  evaluationCase: ContentRetrievalEvaluationCase,
  results: readonly RetrievedContentChunk[],
  k: number,
): { outcome: CaseOutcome; evaluation: ContentRetrievalCaseEvaluation } {
  const predictedBlockIds = collectPredictedBlockIds(results, k);
  const expected = uniqueStrings(evaluationCase.expectedBlockIds);
  const predicted = uniqueStrings(predictedBlockIds);
  const expectedSet = new Set(expected);
  const invalidBlockIds = predicted.filter((blockId) => !evaluationCase.snapshot.blocks.some((block) => block.id === blockId));

  if (expected.length === 0) {
    return {
      outcome: {
        recallAtK: 0,
        precisionAtK: 0,
        mrr: 0,
        hitRate: 0,
      },
      evaluation: {
        caseId: evaluationCase.id,
        query: evaluationCase.query,
        expectedBlockIds: expected,
        predictedBlockIds: predicted,
        invalidBlockIds,
        firstRelevantRank: null,
        hit: false,
        topResults: results.slice(0, k),
      },
    };
  }

  const truePositives = predicted.filter((blockId) => expectedSet.has(blockId)).length;
  const firstHitRank = results.slice(0, k).findIndex((entry) => entry.chunk.blockIds.some((blockId) => expectedSet.has(blockId)));

  return {
    outcome: {
      recallAtK: truePositives / expected.length,
      precisionAtK: predicted.length > 0 ? truePositives / predicted.length : 0,
      mrr: firstHitRank >= 0 ? 1 / (firstHitRank + 1) : 0,
      hitRate: truePositives > 0 ? 1 : 0,
    },
    evaluation: {
      caseId: evaluationCase.id,
      query: evaluationCase.query,
      expectedBlockIds: expected,
      predictedBlockIds: predicted,
      invalidBlockIds,
      firstRelevantRank: firstHitRank >= 0 ? firstHitRank + 1 : null,
      hit: truePositives > 0,
      topResults: results.slice(0, k),
    },
  };
}

function aggregateMetrics(outcomes: readonly CaseOutcome[]): RetrievalMetrics {
  if (outcomes.length === 0) {
    return {
      recallAtK: 0,
      precisionAtK: 0,
      mrr: 0,
      hitRate: 0,
    };
  }

  const totals = outcomes.reduce(
    (accumulator, outcome) => ({
      recallAtK: accumulator.recallAtK + outcome.recallAtK,
      precisionAtK: accumulator.precisionAtK + outcome.precisionAtK,
      mrr: accumulator.mrr + outcome.mrr,
      hitRate: accumulator.hitRate + outcome.hitRate,
    }),
    {
      recallAtK: 0,
      precisionAtK: 0,
      mrr: 0,
      hitRate: 0,
    },
  );

  return {
    recallAtK: totals.recallAtK / outcomes.length,
    precisionAtK: totals.precisionAtK / outcomes.length,
    mrr: totals.mrr / outcomes.length,
    hitRate: totals.hitRate / outcomes.length,
  };
}

async function evaluateRetriever(
  retriever: ContentRetriever,
  dataset: ContentRetrievalEvaluationDataset,
  k: number,
  chunker: ContentChunker,
): Promise<ContentRetrievalMethodEvaluation> {
  const outcomes: CaseOutcome[] = [];
  const evaluations: ContentRetrievalCaseEvaluation[] = [];

  for (const evaluationCase of dataset.cases) {
    const chunks = chunker.chunk(evaluationCase.snapshot);
    const results = await Promise.resolve(retriever.retrieve({ query: evaluationCase.query, limit: k }, evaluationCase.snapshot, chunks));
    const result = evaluateCase(evaluationCase, results, k);
    outcomes.push(result.outcome);
    evaluations.push(result.evaluation);
  }

  return {
    metrics: aggregateMetrics(outcomes),
    cases: evaluations,
  };
}

export async function runContentRetrievalEvaluation(
  dataset: ContentRetrievalEvaluationDataset,
  retrievers: ContentRetrievalEvaluationRetrievers,
  options: ContentRetrievalEvaluationOptions = {},
): Promise<ContentRetrievalEvaluationResult> {
  const k = normalizeK(options.k);
  const chunker = options.chunker ?? defaultContentChunker;

  const lexical = await evaluateRetriever(retrievers.lexical, dataset, k, chunker);
  const semantic = await evaluateRetriever(retrievers.semantic, dataset, k, chunker);
  const hybrid = await evaluateRetriever(retrievers.hybrid, dataset, k, chunker);

  return {
    dataset: dataset.id,
    cases: dataset.cases.length,
    lexical: lexical.metrics,
    semantic: semantic.metrics,
    hybrid: hybrid.metrics,
  };
}

export async function evaluateContentRetrievalMethod(
  retriever: ContentRetriever,
  dataset: ContentRetrievalEvaluationDataset,
  options: ContentRetrievalEvaluationOptions = {},
): Promise<ContentRetrievalMethodEvaluation> {
  const k = normalizeK(options.k);
  const chunker = options.chunker ?? defaultContentChunker;
  return evaluateRetriever(retriever, dataset, k, chunker);
}

export { defaultContentChunker };
