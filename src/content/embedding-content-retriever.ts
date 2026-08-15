import type { PageContentSnapshot } from '../contracts/page-content-schema';
import { defaultContentChunker, type ContentChunk } from './content-chunker';
import type { ContentRetrievalQuery, ContentRetriever, RetrievedContentChunk } from './content-retriever';
import {
  InMemoryContentEmbeddingIndex,
  type EmbeddingProviderStatus,
  type ContentEmbeddingIndex,
  type ContentEmbeddingProvider,
  UnavailableContentEmbeddingProvider,
} from './content-embedding';

const DEFAULT_LIMIT = 12;

export interface EmbeddingRetrievalDiagnostics {
  snapshotId: string | null;
  query: string;
  status: EmbeddingProviderStatus;
  chunkCount: number;
  candidateCount: number;
  selectedCount: number;
  cacheHit: boolean;
  fallbackUsed: boolean;
}

function readProviderStatus(provider: ContentEmbeddingProvider): { status: EmbeddingProviderStatus; modelId: string; error?: string } {
  if (typeof provider.getStatusInfo === 'function') {
    return provider.getStatusInfo();
  }

  if (typeof provider.getStatus === 'function') {
    return {
      status: provider.getStatus(),
      modelId: provider.cacheKey ?? 'embedding-provider',
    };
  }

  return {
    status: 'ready',
    modelId: provider.cacheKey ?? 'embedding-provider',
  };
}

function normalizeLimit(limit: number | undefined): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) {
    return DEFAULT_LIMIT;
  }

  const normalized = Math.trunc(limit);
  return normalized > 0 ? normalized : 0;
}

function createSignature(snapshot: PageContentSnapshot, chunks: readonly ContentChunk[]): string {
  return [
    snapshot.snapshotId,
    snapshot.url,
    snapshot.title,
    ...chunks.map((chunk) => `${chunk.id}:${chunk.blockIds.join(',')}:${chunk.text}`),
  ].join('|');
}

function createProviderSignature(provider: ContentEmbeddingProvider | null): string {
  if (!provider) {
    return 'unavailable';
  }

  return provider.cacheKey ?? provider.constructor.name ?? 'embedding-provider';
}

function asEntries(results: readonly RetrievedContentChunk[], source: 'embedding'): readonly RetrievedContentChunk[] {
  return results.map((entry) => ({
    ...entry,
    retrievalSource: source,
  }));
}

export interface EmbeddingContentRetrieverOptions {
  limit?: number;
  indexFactory?: (provider: ContentEmbeddingProvider) => ContentEmbeddingIndex;
}

export class EmbeddingContentRetriever implements ContentRetriever {
  private index: ContentEmbeddingIndex | null = null;
  private signature = '';
  private providerSignature = '';
  private diagnostics: EmbeddingRetrievalDiagnostics | null = null;

  constructor(
    private readonly provider: ContentEmbeddingProvider | null = null,
    private readonly options: EmbeddingContentRetrieverOptions = {},
  ) {}

  async retrieve(
    query: ContentRetrievalQuery,
    snapshot: PageContentSnapshot,
    chunks?: readonly ContentChunk[],
  ): Promise<readonly RetrievedContentChunk[]> {
    const normalizedQuery = query.query.trim();
    if (normalizedQuery.length === 0) {
      this.diagnostics = {
        snapshotId: snapshot.snapshotId,
        query: query.query,
        status: 'ready',
        chunkCount: 0,
        candidateCount: 0,
        selectedCount: 0,
        cacheHit: false,
        fallbackUsed: false,
      };
      return [];
    }

    if (!this.provider) {
      this.diagnostics = {
        snapshotId: snapshot.snapshotId,
        query: query.query,
        status: 'unavailable',
        chunkCount: 0,
        candidateCount: 0,
        selectedCount: 0,
        cacheHit: false,
        fallbackUsed: true,
      };
      return [];
    }

    const providerStatus = readProviderStatus(this.provider);
    if (providerStatus.status !== 'ready') {
      this.diagnostics = {
        snapshotId: snapshot.snapshotId,
        query: query.query,
        status: providerStatus.status,
        chunkCount: 0,
        candidateCount: 0,
        selectedCount: 0,
        cacheHit: false,
        fallbackUsed: true,
      };
      return [];
    }

    const sourceChunks = chunks ?? defaultContentChunker.chunk(snapshot);
    if (sourceChunks.length === 0) {
      this.diagnostics = {
        snapshotId: snapshot.snapshotId,
        query: query.query,
        status: 'ready',
        chunkCount: 0,
        candidateCount: 0,
        selectedCount: 0,
        cacheHit: false,
        fallbackUsed: false,
      };
      return [];
    }

    const signature = createSignature(snapshot, sourceChunks);
    const providerSignature = createProviderSignature(this.provider);
    const cacheHit = Boolean(
      this.index &&
      this.index.snapshotId === snapshot.snapshotId &&
      this.signature === signature &&
      this.providerSignature === providerSignature,
    );

    if (!cacheHit) {
      const indexFactory = this.options.indexFactory ?? ((provider: ContentEmbeddingProvider) => new InMemoryContentEmbeddingIndex(provider));
      this.index = indexFactory(this.provider);
      try {
        await this.index.build(snapshot.snapshotId, sourceChunks);
      } catch {
        this.index = null;
        this.providerSignature = providerSignature;
        this.signature = signature;
        this.diagnostics = {
          snapshotId: snapshot.snapshotId,
          query: query.query,
          status: 'error',
          chunkCount: sourceChunks.length,
          candidateCount: 0,
          selectedCount: 0,
          cacheHit: false,
          fallbackUsed: true,
        };
        return [];
      }
      this.signature = signature;
      this.providerSignature = providerSignature;
    }

    try {
      const index = this.index;
      if (!index) {
        throw new Error('Embedding index is unavailable.');
      }

      const limit = normalizeLimit(query.limit);
      if (limit === 0) {
        this.diagnostics = {
          snapshotId: snapshot.snapshotId,
          query: query.query,
          status: 'ready',
          chunkCount: sourceChunks.length,
          candidateCount: index.entryCount ?? 0,
          selectedCount: 0,
          cacheHit,
          fallbackUsed: false,
        };
        return [];
      }

      const results = asEntries(await index.search(normalizedQuery, limit), 'embedding');
      this.diagnostics = {
        snapshotId: snapshot.snapshotId,
        query: query.query,
        status: 'ready',
        chunkCount: sourceChunks.length,
        candidateCount: index.entryCount ?? 0,
        selectedCount: results.length,
        cacheHit,
        fallbackUsed: false,
      };
      return results;
    } catch {
      this.diagnostics = {
        snapshotId: snapshot.snapshotId,
        query: query.query,
        status: 'error',
        chunkCount: sourceChunks.length,
        candidateCount: this.index?.entryCount ?? 0,
        selectedCount: 0,
        cacheHit,
        fallbackUsed: true,
      };
      return [];
    }
  }

  getDiagnostics(): EmbeddingRetrievalDiagnostics | null {
    return this.diagnostics;
  }

  getStatusInfo(): { status: EmbeddingProviderStatus; modelId: string; error?: string } {
    return readProviderStatus(this.provider ?? new UnavailableContentEmbeddingProvider());
  }
}

export function createUnavailableEmbeddingContentRetriever(): EmbeddingContentRetriever {
  return new EmbeddingContentRetriever(new UnavailableContentEmbeddingProvider());
}

export const defaultEmbeddingContentRetriever = createUnavailableEmbeddingContentRetriever();
