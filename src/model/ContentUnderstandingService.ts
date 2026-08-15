import type { PageContentSnapshot } from '../contracts/page-content-schema';
import type {
  ContentFindResult,
  ContentMatch,
  ContentTaskType,
  PageAnswer,
  PageAnswerEvidence,
  PageSummary,
} from '../contracts/page-understanding-schema';
import {
  buildPageAnswerModelRequest,
  buildRetrievedContentFindModelRequest,
  buildSummaryModelRequest,
  parseContentFindResult,
  parsePageAnswer,
  parsePageSummary,
} from './content-understanding';
import type { Model } from './types';
import type { ContentHighlightResult } from '../content/content-highlighter';
import { defaultContentChunker, type ContentChunker } from '../content/content-chunker';
import { defaultContentEvidenceSelector, type ContentEvidenceSelector } from '../content/content-evidence-selector';
import { defaultContentRetriever as defaultLexicalContentRetriever } from '../content/lexical-content-retriever';
import { defaultHybridContentRetriever, HybridContentRetriever } from '../content/hybrid-content-retriever';
import { EmbeddingContentRetriever } from '../content/embedding-content-retriever';
import type { ContentRetriever } from '../content/content-retriever';
import type { ContentEmbeddingProvider } from '../content/content-embedding';
import type { EmbeddingRetrievalDiagnostics } from '../content/embedding-content-retriever';
import type { HybridRetrievalDiagnostics } from '../content/hybrid-content-retriever';

export type ContentSnapshotExtractor = () => Promise<PageContentSnapshot>;
export type ContentHighlightExecutor = (blockIds: readonly string[], snapshotId: string) => Promise<ContentHighlightResult>;
export type RetrievalMode = 'hybrid' | 'lexical' | 'none';

export interface RetrievalDiagnostics {
  mode: RetrievalMode;
  query: string;
  chunkCount: number;
  lexicalCandidateCount: number;
  semanticCandidateCount: number;
  selectedEvidenceCount: number;
  embeddingAvailable: boolean;
  fallbackUsed: boolean;
}

export interface RetrievalDiagnosticsSnapshot {
  providerStatus: ReturnType<ContentUnderstandingService['getEmbeddingStatus']>;
  find: RetrievalDiagnostics | null;
  answer: RetrievalDiagnostics | null;
}

export type ContentUnderstandingErrorCode =
  | 'INVALID_QUERY'
  | 'EXTRACTION_FAILED'
  | 'MODEL_FAILURE'
  | 'MALFORMED_MODEL_OUTPUT'
  | 'STALE_SNAPSHOT'
  | 'HIGHLIGHT_UNAVAILABLE'
  | 'HIGHLIGHT_FAILED';

export class ContentUnderstandingError extends Error {
  constructor(
    public readonly code: ContentUnderstandingErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ContentUnderstandingError';
  }
}

function wrapError(code: ContentUnderstandingErrorCode, message: string, error: unknown): ContentUnderstandingError {
  return new ContentUnderstandingError(code, message, {
    cause: error instanceof Error ? error : undefined,
  });
}

function normalizeQuery(query: string): string {
  const normalized = query.trim();
  if (normalized.length === 0) {
    throw new ContentUnderstandingError('INVALID_QUERY', 'Content query must be a non-empty string.');
  }

  return normalized;
}

function relevanceRank(relevance: ContentMatch['relevance']): number {
  switch (relevance) {
    case 'high':
      return 0;
    case 'medium':
      return 1;
    case 'low':
      return 2;
  }
}

function sortMatches(matches: readonly ContentMatch[]): ContentMatch[] {
  return matches
    .map((match, index) => ({ match, index }))
    .sort((left, right) => {
      const rankDelta = relevanceRank(left.match.relevance) - relevanceRank(right.match.relevance);
      return rankDelta !== 0 ? rankDelta : left.index - right.index;
    })
    .map(({ match }) => match);
}

function relevanceRankFromEvidence(relevance: PageAnswerEvidence['relevance']): number {
  return relevanceRank(relevance);
}

function sortAnswerEvidence(evidence: readonly PageAnswerEvidence[]): PageAnswerEvidence[] {
  return evidence
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const rankDelta = relevanceRankFromEvidence(left.item.relevance) - relevanceRankFromEvidence(right.item.relevance);
      return rankDelta !== 0 ? rankDelta : left.index - right.index;
    })
    .map(({ item }) => item);
}

function dedupeBlockIds(blockIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const blockId of blockIds) {
    if (seen.has(blockId)) {
      continue;
    }
    seen.add(blockId);
    result.push(blockId);
  }
  return result;
}

function readRetrieverDiagnostics(
  retriever: ContentRetriever,
): { hybrid: HybridRetrievalDiagnostics | null; embedding: EmbeddingRetrievalDiagnostics | null } {
  const maybe = retriever as { getDiagnostics?: () => unknown };
  const diagnostics = typeof maybe.getDiagnostics === 'function' ? maybe.getDiagnostics() : null;
  if (!diagnostics || typeof diagnostics !== 'object') {
    return { hybrid: null, embedding: null };
  }

  if (
    'lexicalCandidateCount' in diagnostics &&
    'semanticCandidateCount' in diagnostics &&
    'selectedCount' in diagnostics &&
    'fallbackUsed' in diagnostics
  ) {
    return { hybrid: diagnostics as HybridRetrievalDiagnostics, embedding: null };
  }

  if (
    'candidateCount' in diagnostics &&
    'selectedCount' in diagnostics &&
    'cacheHit' in diagnostics &&
    'fallbackUsed' in diagnostics
  ) {
    return { hybrid: null, embedding: diagnostics as EmbeddingRetrievalDiagnostics };
  }

  return { hybrid: null, embedding: null };
}

function buildRetrievalDiagnostics(
  mode: RetrievalMode,
  query: string,
  chunkCount: number,
  lexicalCandidateCount: number,
  semanticCandidateCount: number,
  selectedEvidenceCount: number,
  embeddingAvailable: boolean,
  fallbackUsed: boolean,
): RetrievalDiagnostics {
  return {
    mode,
    query,
    chunkCount,
    lexicalCandidateCount,
    semanticCandidateCount,
    selectedEvidenceCount,
    embeddingAvailable,
    fallbackUsed,
  };
}

function buildInsufficientPageAnswer(snapshot: PageContentSnapshot): PageAnswer {
  return {
    version: 1,
    snapshotId: snapshot.snapshotId,
    answer: "I couldn't find enough information on this page to answer that.",
    evidence: [],
    status: 'insufficient_evidence',
  };
}

function assessRetrievalConfidence(
  retrieved: readonly { score: number }[],
  evidence: readonly { score: number }[],
): 'high' | 'medium' | 'low' | 'none' {
  if (retrieved.length === 0 || evidence.length === 0) {
    return 'none';
  }

  const topRetrieved = retrieved[0]?.score ?? 0;
  const topEvidence = evidence[0]?.score ?? 0;
  const evidenceCount = evidence.length;

  if (topRetrieved >= 850 || topEvidence >= 850) {
    return 'high';
  }

  if (topRetrieved >= 300 || topEvidence >= 300 || evidenceCount >= 2) {
    return 'medium';
  }

  if (topRetrieved > 0 || topEvidence > 0) {
    return 'low';
  }

  return 'none';
}

export interface ContentUnderstandingServiceOptions {
  chunker?: ContentChunker;
  retriever?: ContentRetriever;
  evidenceSelector?: ContentEvidenceSelector;
  highlightContentBlocks?: ContentHighlightExecutor;
  embeddingProvider?: ContentEmbeddingProvider | null;
  onRetrievalDiagnostics?: (diagnostics: RetrievalDiagnosticsSnapshot) => void;
}

const DEFAULT_RETRIEVAL_LIMIT = 12;
const DEFAULT_EVIDENCE_MAX_CHUNKS = 4;
const DEFAULT_EVIDENCE_MAX_CHARACTERS = 2_400;

export class ContentUnderstandingService {
  private readonly chunker: ContentChunker;
  private readonly retriever: ContentRetriever;
  private readonly evidenceSelector: ContentEvidenceSelector;
  private readonly diagnosticsCallback?: (diagnostics: RetrievalDiagnosticsSnapshot) => void;
  private retrievalDiagnostics: RetrievalDiagnosticsSnapshot;

  constructor(
    private readonly model: Model,
    private readonly extractPageContentSnapshot: ContentSnapshotExtractor,
    private readonly options: ContentUnderstandingServiceOptions = {},
  ) {
    this.chunker = options.chunker ?? defaultContentChunker;
    this.diagnosticsCallback = options.onRetrievalDiagnostics;
    this.retriever = options.retriever ?? (
      options.embeddingProvider
        ? new HybridContentRetriever(
          defaultLexicalContentRetriever,
          new EmbeddingContentRetriever(options.embeddingProvider),
        )
        : defaultHybridContentRetriever
    );
    this.evidenceSelector = options.evidenceSelector ?? defaultContentEvidenceSelector;
    this.retrievalDiagnostics = {
      providerStatus: this.getEmbeddingStatus(),
      find: null,
      answer: null,
    };
  }

  getEmbeddingStatus(): { status: 'unavailable' | 'loading' | 'ready' | 'error'; modelId?: string; error?: string } {
    const provider = this.options.embeddingProvider;
    if (!provider) {
      return { status: 'unavailable' };
    }

    if (typeof (provider as { getStatusInfo?: () => { status: 'unavailable' | 'loading' | 'ready' | 'error'; modelId: string; error?: string } }).getStatusInfo === 'function') {
      return (provider as { getStatusInfo: () => { status: 'unavailable' | 'loading' | 'ready' | 'error'; modelId: string; error?: string } }).getStatusInfo();
    }

    if (typeof provider.getStatus === 'function') {
      return {
        status: provider.getStatus(),
        modelId: provider.cacheKey,
      };
    }

    return { status: 'unavailable' };
  }

  getRetrievalDiagnostics(): RetrievalDiagnosticsSnapshot {
    return {
      providerStatus: this.getEmbeddingStatus(),
      find: this.retrievalDiagnostics.find,
      answer: this.retrievalDiagnostics.answer,
    };
  }

  async summarize(): Promise<PageSummary> {
    const snapshot = await this.loadSnapshot();
    let responseText: string;

    try {
      const response = await this.model.generate(buildSummaryModelRequest(snapshot));
      responseText = response.text;
    } catch (error) {
      throw wrapError('MODEL_FAILURE', 'Failed to generate a page summary.', error);
    }

    try {
      return parsePageSummary(responseText, snapshot.snapshotId);
    } catch (error) {
      throw wrapError('MALFORMED_MODEL_OUTPUT', 'The model returned an invalid page summary.', error);
    }
  }

  async findContent(query: string): Promise<ContentFindResult> {
    const normalizedQuery = normalizeQuery(query);
    const snapshot = await this.loadSnapshot();
    const chunks = this.chunker.chunk(snapshot);
    const retrieved = await Promise.resolve(this.retriever.retrieve({ query: normalizedQuery, limit: DEFAULT_RETRIEVAL_LIMIT }, snapshot, chunks));
    const providerStatus = this.getEmbeddingStatus();
    const retrieverDiagnostics = readRetrieverDiagnostics(this.retriever);
    const mode: RetrievalMode = retrieverDiagnostics.hybrid?.mode
      ?? (retrieverDiagnostics.embedding && retrieverDiagnostics.embedding.status === 'ready' && retrieved.length > 0 ? 'hybrid' : (retrieved.length > 0 ? 'lexical' : 'none'));
    const lexicalCandidateCount = retrieverDiagnostics.hybrid?.lexicalCandidateCount ?? retrieved.length;
    const semanticCandidateCount = retrieverDiagnostics.hybrid?.semanticCandidateCount ?? (retrieverDiagnostics.embedding?.status === 'ready' ? retrieved.length : 0);
    const fallbackUsed = retrieverDiagnostics.hybrid?.fallbackUsed ?? (retrieverDiagnostics.embedding ? retrieverDiagnostics.embedding.fallbackUsed : providerStatus.status !== 'ready');

    if (retrieved.length === 0) {
      this.recordRetrievalDiagnostics('find', buildRetrievalDiagnostics(
        'none',
        normalizedQuery,
        chunks.length,
        0,
        0,
        0,
        providerStatus.status === 'ready',
        fallbackUsed,
      ));
      return {
        version: 1,
        snapshotId: snapshot.snapshotId,
        matches: [],
      };
    }

    const evidence = this.evidenceSelector.select(retrieved, {
      maxChunks: DEFAULT_EVIDENCE_MAX_CHUNKS,
      maxCharacters: DEFAULT_EVIDENCE_MAX_CHARACTERS,
    });

    if (evidence.length === 0) {
      this.recordRetrievalDiagnostics('find', buildRetrievalDiagnostics(
        'none',
        normalizedQuery,
        chunks.length,
        lexicalCandidateCount,
        semanticCandidateCount,
        0,
        providerStatus.status === 'ready',
        fallbackUsed,
      ));
      return {
        version: 1,
        snapshotId: snapshot.snapshotId,
        matches: [],
      };
    }

    let responseText: string;

    try {
      const response = await this.model.generate(buildRetrievedContentFindModelRequest(normalizedQuery, snapshot, evidence));
      responseText = response.text;
    } catch (error) {
      throw wrapError('MODEL_FAILURE', 'Failed to find content on the page.', error);
    }

    try {
      const result = parseContentFindResult(responseText, snapshot);
      const allowedBlockIds = new Set(evidence.flatMap((item) => item.blockIds));
      for (const match of result.matches) {
        if (!allowedBlockIds.has(match.blockId)) {
          throw new Error(`matches references block ${match.blockId} outside the supplied evidence.`);
        }
      }
      this.recordRetrievalDiagnostics('find', buildRetrievalDiagnostics(
        mode,
        normalizedQuery,
        chunks.length,
        lexicalCandidateCount,
        semanticCandidateCount,
        evidence.length,
        providerStatus.status === 'ready',
        fallbackUsed,
      ));
      return result;
    } catch (error) {
      throw wrapError('MALFORMED_MODEL_OUTPUT', 'The model returned an invalid content-find result.', error);
    }
  }

  async findContentAndHighlight(query: string): Promise<ContentFindResult> {
    const result = await this.findContent(query);
    await this.highlightContentFindResult(result);
    return result;
  }

  async answerQuestion(query: string): Promise<PageAnswer> {
    const normalizedQuery = normalizeQuery(query);
    const snapshot = await this.loadSnapshot();
    const chunks = this.chunker.chunk(snapshot);
    const retrieved = await Promise.resolve(this.retriever.retrieve({ query: normalizedQuery, limit: DEFAULT_RETRIEVAL_LIMIT }, snapshot, chunks));
    const providerStatus = this.getEmbeddingStatus();
    const retrieverDiagnostics = readRetrieverDiagnostics(this.retriever);
    const mode: RetrievalMode = retrieverDiagnostics.hybrid?.mode
      ?? (retrieverDiagnostics.embedding && retrieverDiagnostics.embedding.status === 'ready' && retrieved.length > 0 ? 'hybrid' : (retrieved.length > 0 ? 'lexical' : 'none'));
    const lexicalCandidateCount = retrieverDiagnostics.hybrid?.lexicalCandidateCount ?? retrieved.length;
    const semanticCandidateCount = retrieverDiagnostics.hybrid?.semanticCandidateCount ?? (retrieverDiagnostics.embedding?.status === 'ready' ? retrieved.length : 0);
    const fallbackUsed = retrieverDiagnostics.hybrid?.fallbackUsed ?? (retrieverDiagnostics.embedding ? retrieverDiagnostics.embedding.fallbackUsed : providerStatus.status !== 'ready');

    if (retrieved.length === 0) {
      this.recordRetrievalDiagnostics('answer', buildRetrievalDiagnostics(
        'none',
        normalizedQuery,
        chunks.length,
        0,
        0,
        0,
        providerStatus.status === 'ready',
        fallbackUsed,
      ));
      return buildInsufficientPageAnswer(snapshot);
    }

    const evidence = this.evidenceSelector.select(retrieved, {
      maxChunks: DEFAULT_EVIDENCE_MAX_CHUNKS,
      maxCharacters: DEFAULT_EVIDENCE_MAX_CHARACTERS,
    });

    if (evidence.length === 0) {
      this.recordRetrievalDiagnostics('answer', buildRetrievalDiagnostics(
        'none',
        normalizedQuery,
        chunks.length,
        lexicalCandidateCount,
        semanticCandidateCount,
        0,
        providerStatus.status === 'ready',
        fallbackUsed,
      ));
      return buildInsufficientPageAnswer(snapshot);
    }

    const confidence = assessRetrievalConfidence(retrieved, evidence);
    if (confidence === 'low' || confidence === 'none') {
      this.recordRetrievalDiagnostics('answer', buildRetrievalDiagnostics(
        mode,
        normalizedQuery,
        chunks.length,
        lexicalCandidateCount,
        semanticCandidateCount,
        evidence.length,
        providerStatus.status === 'ready',
        fallbackUsed,
      ));
      return buildInsufficientPageAnswer(snapshot);
    }

    let responseText: string;
    try {
      const response = await this.model.generate(buildPageAnswerModelRequest(normalizedQuery, snapshot, evidence));
      responseText = response.text;
    } catch (error) {
      throw wrapError('MODEL_FAILURE', 'Failed to answer the page question.', error);
    }

    try {
      const allowedBlockIds = evidence.flatMap((item) => item.blockIds);
      const result = parsePageAnswer(responseText, snapshot, allowedBlockIds);
      const allowedSet = new Set(allowedBlockIds);
      for (const item of result.evidence) {
        if (!allowedSet.has(item.blockId)) {
          throw new Error(`evidence references block ${item.blockId} outside the supplied evidence.`);
        }
      }
      this.recordRetrievalDiagnostics('answer', buildRetrievalDiagnostics(
        mode,
        normalizedQuery,
        chunks.length,
        lexicalCandidateCount,
        semanticCandidateCount,
        evidence.length,
        providerStatus.status === 'ready',
        fallbackUsed,
      ));
      return result;
    } catch (error) {
      throw wrapError('MALFORMED_MODEL_OUTPUT', 'The model returned an invalid page answer.', error);
    }
  }

  async answerQuestionAndHighlight(query: string): Promise<{ result: PageAnswer; highlight: ContentHighlightResult }> {
    const result = await this.answerQuestion(query);
    const highlight = await this.highlightPageAnswer(result);
    return { result, highlight };
  }

  async highlightContentFindResult(result: ContentFindResult): Promise<ContentHighlightResult> {
    const orderedMatches = sortMatches(result.matches);
    const blockIds = orderedMatches.map((match) => match.blockId);
    return this.highlightContentBlockIds(blockIds, result.snapshotId);
  }

  async highlightPageAnswer(result: PageAnswer): Promise<ContentHighlightResult> {
    const orderedEvidence = sortAnswerEvidence(result.evidence);
    const blockIds = orderedEvidence.map((item) => item.blockId);
    return this.highlightContentBlockIds(blockIds, result.snapshotId);
  }

  async highlightContentBlockIds(blockIds: readonly string[], snapshotId: string): Promise<ContentHighlightResult> {
    const currentSnapshot = await this.loadSnapshot();
    if (currentSnapshot.snapshotId !== snapshotId) {
      throw new ContentUnderstandingError(
        'STALE_SNAPSHOT',
        `Content result snapshot ${snapshotId} does not match the current snapshot ${currentSnapshot.snapshotId}.`,
      );
    }

    const normalizedBlockIds = dedupeBlockIds(blockIds);
    if (normalizedBlockIds.length === 0) {
      return {
        snapshotId,
        orderedBlockIds: [],
        highlightedBlockIds: [],
        missingBlockIds: [],
      };
    }

    const executor = this.options.highlightContentBlocks;
    if (!executor) {
      throw new ContentUnderstandingError(
        'HIGHLIGHT_UNAVAILABLE',
        'No highlight executor was configured for content finding.',
      );
    }

    try {
      return await executor(normalizedBlockIds, currentSnapshot.snapshotId);
    } catch (error) {
      throw wrapError('HIGHLIGHT_FAILED', 'Failed to highlight matching content blocks.', error);
    }
  }

  async run(task: ContentTaskType, query = ''): Promise<PageSummary | ContentFindResult | PageAnswer> {
    if (task === 'SUMMARIZE') {
      return this.summarize();
    }

    if (task === 'ANSWER_FROM_PAGE') {
      return this.answerQuestion(query);
    }

    return this.findContent(query);
  }

  private async loadSnapshot(): Promise<PageContentSnapshot> {
    try {
      return await this.extractPageContentSnapshot();
    } catch (error) {
      throw wrapError('EXTRACTION_FAILED', 'Failed to extract the current page content snapshot.', error);
    }
  }

  private recordRetrievalDiagnostics(kind: 'find' | 'answer', diagnostics: RetrievalDiagnostics): void {
    this.retrievalDiagnostics = {
      providerStatus: this.getEmbeddingStatus(),
      find: kind === 'find' ? diagnostics : this.retrievalDiagnostics.find,
      answer: kind === 'answer' ? diagnostics : this.retrievalDiagnostics.answer,
    };
    this.diagnosticsCallback?.(this.getRetrievalDiagnostics());
  }
}

export {
  buildPageAnswerModelRequest,
  buildRetrievedContentFindModelRequest,
  buildSummaryModelRequest,
  parseContentFindResult,
  parsePageAnswer,
  parsePageSummary,
  sortMatches,
};
export { buildContentFindModelRequest } from './content-understanding';
export type { ContentHighlightResult } from '../content/content-highlighter';
