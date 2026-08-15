import type { PageContentSnapshot } from '../contracts/page-content-schema';
import { defaultContentChunker, type ContentChunk } from './content-chunker';
import type { ContentRetrievalQuery, ContentRetriever, RetrievedContentChunk } from './content-retriever';
import { defaultContentRetriever as defaultLexicalContentRetriever } from './lexical-content-retriever';
import { defaultEmbeddingContentRetriever } from './embedding-content-retriever';

export interface HybridRetrievalOptions {
  lexicalWeight: number;
  semanticWeight: number;
  maxCandidates: number;
}

export interface HybridRetrievalDiagnostics {
  mode: 'hybrid' | 'lexical' | 'none';
  lexicalCandidateCount: number;
  semanticCandidateCount: number;
  selectedCount: number;
  fallbackUsed: boolean;
}

export interface HybridContentRetrieverOptions {
  hybrid: HybridRetrievalOptions;
}

const DEFAULT_HYBRID_OPTIONS: HybridRetrievalOptions = {
  lexicalWeight: 0.7,
  semanticWeight: 0.3,
  maxCandidates: 12,
};

function normalizeWeight(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }

  return value;
}

function normalizeScores(results: readonly RetrievedContentChunk[]): Map<string, number> {
  const maxScore = Math.max(0, ...results.map((entry) => entry.score));
  const normalized = new Map<string, number>();

  for (const entry of results) {
    normalized.set(entry.chunk.id, maxScore > 0 ? entry.score / maxScore : 0);
  }

  return normalized;
}

function buildChunkOrder(chunks: readonly ContentChunk[] | undefined, results: readonly RetrievedContentChunk[]): Map<string, number> {
  const order = new Map<string, number>();
  if (chunks && chunks.length > 0) {
    chunks.forEach((chunk, index) => {
      order.set(chunk.id, index);
    });
    return order;
  }

  results.forEach((entry, index) => {
    if (!order.has(entry.chunk.id)) {
      order.set(entry.chunk.id, index);
    }
  });

  return order;
}

function limitCount(queryLimit: number | undefined, maxCandidates: number): number {
  const normalizedQueryLimit = typeof queryLimit === 'number' && Number.isFinite(queryLimit) ? Math.max(0, Math.trunc(queryLimit)) : maxCandidates;
  return Math.min(maxCandidates, normalizedQueryLimit);
}

interface HybridCandidate extends RetrievedContentChunk {
  order: number;
  combinedScore: number;
}

export class HybridContentRetriever implements ContentRetriever {
  private diagnostics: HybridRetrievalDiagnostics | null = null;

  constructor(
    private readonly lexicalRetriever: ContentRetriever = defaultLexicalContentRetriever,
    private readonly semanticRetriever: ContentRetriever = defaultEmbeddingContentRetriever,
    private readonly options: HybridRetrievalOptions = DEFAULT_HYBRID_OPTIONS,
  ) {}

  async retrieve(
    query: ContentRetrievalQuery,
    snapshot: PageContentSnapshot,
    chunks?: readonly ContentChunk[],
  ): Promise<readonly RetrievedContentChunk[]> {
    const sourceChunks = chunks ?? defaultContentChunker.chunk(snapshot);
    const [lexicalOutcome, semanticOutcome] = await Promise.allSettled([
      Promise.resolve(this.lexicalRetriever.retrieve(query, snapshot, sourceChunks)),
      Promise.resolve(this.semanticRetriever.retrieve(query, snapshot, sourceChunks)),
    ]);

    const lexicalResultsRaw = lexicalOutcome.status === 'fulfilled' ? lexicalOutcome.value : [];
    const semanticResultsRaw = semanticOutcome.status === 'fulfilled' ? semanticOutcome.value : [];
    const semanticDiagnosticsSource = this.semanticRetriever as unknown as { getDiagnostics?: () => unknown };
    const semanticDiagnostics = typeof semanticDiagnosticsSource.getDiagnostics === 'function'
      ? (semanticDiagnosticsSource.getDiagnostics() as { status?: string } | null)
      : null;
    const fallbackUsed = lexicalOutcome.status !== 'fulfilled'
      || semanticOutcome.status !== 'fulfilled'
      || (semanticDiagnostics !== null && semanticDiagnostics.status !== 'ready');

    const lexicalResults = lexicalResultsRaw.filter((entry) => entry.score > 0);
    const semanticResults = semanticResultsRaw.filter((entry) => entry.score > 0);

    if (lexicalResults.length === 0 && semanticResults.length === 0) {
      this.diagnostics = {
        mode: 'none',
        lexicalCandidateCount: lexicalResults.length,
        semanticCandidateCount: semanticResults.length,
        selectedCount: 0,
        fallbackUsed,
      };
      return [];
    }

    const lexicalWeights = normalizeScores(lexicalResults);
    const semanticWeights = normalizeScores(semanticResults);
    const order = buildChunkOrder(sourceChunks, [...lexicalResults, ...semanticResults]);
    const merged = new Map<string, HybridCandidate>();
    const lexicalWeight = normalizeWeight(this.options.lexicalWeight);
    const semanticWeight = normalizeWeight(this.options.semanticWeight);
    const totalWeight = lexicalWeight + semanticWeight;
    const effectiveTotalWeight = totalWeight > 0 ? totalWeight : 1;

    const addCandidate = (
      entry: RetrievedContentChunk,
      source: 'lexical' | 'embedding',
    ): void => {
      const existing = merged.get(entry.chunk.id);
      const orderIndex = order.get(entry.chunk.id) ?? merged.size;
      if (!existing) {
        merged.set(entry.chunk.id, {
          ...entry,
          retrievalSource: source,
          lexicalScore: source === 'lexical' ? entry.score : undefined,
          semanticScore: source === 'embedding' ? entry.score : undefined,
          combinedScore: entry.score,
          score: entry.score,
          order: orderIndex,
        });
        return;
      }

      const lexicalScore = source === 'lexical' ? entry.score : existing.lexicalScore;
      const semanticScore = source === 'embedding' ? entry.score : existing.semanticScore;
      const lexicalNormalized = lexicalWeights.get(entry.chunk.id) ?? 0;
      const semanticNormalized = semanticWeights.get(entry.chunk.id) ?? 0;
      const combinedScore = Math.round(((lexicalNormalized * lexicalWeight) + (semanticNormalized * semanticWeight)) * 1_000 / effectiveTotalWeight);

      merged.set(entry.chunk.id, {
        ...existing,
        chunk: entry.chunk,
        matchedTerms: uniqueTerms([...existing.matchedTerms, ...entry.matchedTerms]),
        retrievalSource: 'hybrid',
        lexicalScore,
        semanticScore,
        combinedScore,
        score: combinedScore,
        order: orderIndex,
      });
    };

    for (const entry of lexicalResults) {
      const lexicalNormalized = lexicalWeights.get(entry.chunk.id) ?? 0;
      const combinedScore = Math.round((lexicalNormalized * lexicalWeight) * 1_000 / effectiveTotalWeight);
      addCandidate({
        ...entry,
        score: combinedScore,
        combinedScore,
        lexicalScore: entry.score,
        retrievalSource: 'lexical',
      }, 'lexical');
    }

    for (const entry of semanticResults) {
      const semanticNormalized = semanticWeights.get(entry.chunk.id) ?? 0;
      const combinedScore = Math.round((semanticNormalized * semanticWeight) * 1_000 / effectiveTotalWeight);
      addCandidate({
        ...entry,
        score: combinedScore,
        combinedScore,
        semanticScore: entry.score,
        retrievalSource: 'embedding',
      }, 'embedding');
    }

    const results = [...merged.values()]
      .sort((left, right) => {
        const scoreDelta = right.combinedScore - left.combinedScore;
        return scoreDelta !== 0 ? scoreDelta : left.order - right.order;
      })
      .slice(0, limitCount(query.limit, this.options.maxCandidates))
      .map((entry) => ({
        ...entry,
        score: entry.combinedScore,
      }));

    this.diagnostics = {
      mode: semanticResults.length > 0 ? 'hybrid' : 'lexical',
      lexicalCandidateCount: lexicalResults.length,
      semanticCandidateCount: semanticResults.length,
      selectedCount: results.length,
      fallbackUsed,
    };

    return results;
  }

  getDiagnostics(): HybridRetrievalDiagnostics | null {
    return this.diagnostics;
  }
}

function uniqueTerms(terms: readonly string[]): string[] {
  return terms.filter((term, index) => terms.indexOf(term) === index);
}

export const defaultHybridContentRetriever = new HybridContentRetriever();
