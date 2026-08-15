import type { ContentChunk } from './content-chunker';
import type { RetrievedContentChunk } from './content-retriever';

export type EmbeddingProviderStatus = 'unavailable' | 'loading' | 'ready' | 'error';

export interface ContentEmbeddingProvider {
  readonly cacheKey?: string;
  initialize?(): Promise<void>;
  dispose?(): Promise<void>;
  getStatus?(): EmbeddingProviderStatus;
  getStatusInfo?(): { status: EmbeddingProviderStatus; modelId: string; error?: string };
  embed(text: string): Promise<readonly number[]>;
  embedBatch?(texts: readonly string[]): Promise<readonly (readonly number[])[]>;
}

export interface ContentEmbeddingIndex {
  readonly snapshotId: string | null;
  readonly entryCount?: number;
  build(snapshotId: string, chunks: readonly ContentChunk[]): Promise<void>;
  search(query: string, limit?: number): Promise<readonly RetrievedContentChunk[]>;
}

export interface EmbeddingIndexEntry {
  chunk: ContentChunk;
  embedding: readonly number[];
  order: number;
}

const DEFAULT_LIMIT = 12;

function normalizeLimit(limit: number | undefined): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) {
    return DEFAULT_LIMIT;
  }

  const normalized = Math.trunc(limit);
  return normalized > 0 ? normalized : 0;
}

function normalizeVector(vector: readonly number[]): readonly number[] {
  return vector.map((value) => (Number.isFinite(value) ? value : 0));
}

function vectorMagnitude(vector: readonly number[]): number {
  return Math.sqrt(vector.reduce((sum, value) => sum + (value * value), 0));
}

export function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  const normalizedLeft = normalizeVector(left);
  const normalizedRight = normalizeVector(right);

  if (normalizedLeft.length === 0 || normalizedRight.length === 0 || normalizedLeft.length !== normalizedRight.length) {
    return 0;
  }

  const leftMagnitude = vectorMagnitude(normalizedLeft);
  const rightMagnitude = vectorMagnitude(normalizedRight);
  if (leftMagnitude === 0 || rightMagnitude === 0) {
    return 0;
  }

  let dot = 0;
  for (let index = 0; index < normalizedLeft.length; index += 1) {
    dot += normalizedLeft[index] * normalizedRight[index];
  }

  const score = dot / (leftMagnitude * rightMagnitude);
  return Number.isFinite(score) ? score : 0;
}

async function embedTexts(
  provider: ContentEmbeddingProvider,
  texts: readonly string[],
): Promise<readonly (readonly number[])[]> {
  if (texts.length === 0) {
    return [];
  }

  if (provider.embedBatch) {
    const batch = await provider.embedBatch(texts);
    return batch.map((embedding) => normalizeVector(embedding));
  }

  const outputs: (readonly number[])[] = [];
  for (const text of texts) {
    outputs.push(normalizeVector(await provider.embed(text)));
  }
  return outputs;
}

function createChunkIdSignature(chunks: readonly ContentChunk[]): string {
  return chunks
    .map((chunk) => `${chunk.id}:${chunk.blockIds.join(',')}:${chunk.text}`)
    .join('|');
}

export class UnavailableContentEmbeddingProvider implements ContentEmbeddingProvider {
  async embed(): Promise<readonly number[]> {
    throw new Error('Embedding retrieval is unavailable in this build.');
  }
}

export class InMemoryContentEmbeddingIndex implements ContentEmbeddingIndex {
  private entries: EmbeddingIndexEntry[] = [];
  private vectorLength: number | null = null;
  private signature = '';
  private currentSnapshotId: string | null = null;

  constructor(private readonly provider: ContentEmbeddingProvider) {}

  get snapshotId(): string | null {
    return this.currentSnapshotId;
  }

  async build(snapshotId: string, chunks: readonly ContentChunk[]): Promise<void> {
    this.entries = [];
    this.vectorLength = null;
    this.signature = createChunkIdSignature(chunks);

    const embeddings = await embedTexts(this.provider, chunks.map((chunk) => chunk.text));
    for (const [order, chunk] of chunks.entries()) {
      const embedding = embeddings[order] ?? [];
      if (embedding.length === 0) {
        continue;
      }

      if (this.vectorLength === null) {
        this.vectorLength = embedding.length;
      } else if (embedding.length !== this.vectorLength) {
        throw new Error('Embedding vectors must all have the same length.');
      }

      this.entries.push({
        chunk,
        embedding,
        order,
      });
    }

    this.currentSnapshotId = snapshotId;
  }

  async search(query: string, limit?: number): Promise<readonly RetrievedContentChunk[]> {
    const normalizedQuery = query.trim();
    if (normalizedQuery.length === 0 || this.entries.length === 0 || this.vectorLength === null) {
      return [];
    }

    const queryEmbedding = normalizeVector(await this.provider.embed(normalizedQuery));
    if (queryEmbedding.length === 0 || queryEmbedding.length !== this.vectorLength) {
      return [];
    }

    const scored = this.entries
      .map((entry) => {
        const similarity = cosineSimilarity(queryEmbedding, entry.embedding);
        return {
          entry,
          similarity,
        };
      })
      .filter((candidate) => candidate.similarity > 0)
      .sort((left, right) => {
        const scoreDelta = right.similarity - left.similarity;
        return scoreDelta !== 0 ? scoreDelta : left.entry.order - right.entry.order;
      });

    const effectiveLimit = normalizeLimit(limit);
    const selected = effectiveLimit === 0 ? [] : scored.slice(0, effectiveLimit);

    return selected.map(({ entry, similarity }) => ({
      chunk: entry.chunk,
      score: Math.round(similarity * 1_000),
      matchedTerms: [],
      retrievalSource: 'embedding',
      semanticScore: Math.round(similarity * 1_000),
      combinedScore: Math.round(similarity * 1_000),
    }));
  }

  get signatureValue(): string {
    return this.signature;
  }

  get entryCount(): number {
    return this.entries.length;
  }
}
