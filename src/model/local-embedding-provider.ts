import type { ContentEmbeddingProvider } from '../content/content-embedding';

type FeatureExtractionPipeline = (input: string | string[], options?: Record<string, unknown>) => Promise<unknown>;

type TransformersLoader = (config: LocalEmbeddingConfig) => Promise<FeatureExtractionPipeline>;

export const DEFAULT_EMBEDDING_MODEL_ID = 'onnx-community/all-MiniLM-L6-v2-ONNX';

export type EmbeddingProviderStatus = 'unavailable' | 'loading' | 'ready' | 'error';

export interface LocalEmbeddingConfig {
  modelId?: string;
  modelPath?: string;
  device?: string;
}

export interface LocalEmbeddingProviderState {
  status: EmbeddingProviderStatus;
  modelId: string;
  error?: string;
}

function resolveEmbeddingSource(config: LocalEmbeddingConfig): string {
  const source = config.modelPath ?? config.modelId?.trim() ?? DEFAULT_EMBEDDING_MODEL_ID;
  return source.length > 0 ? source : DEFAULT_EMBEDDING_MODEL_ID;
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return typeof error === 'string' ? error : 'Unknown embedding initialization failure';
}

function toNumberArray(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value.map((entry) => (Number.isFinite(entry as number) ? Number(entry) : 0));
  }

  if (ArrayBuffer.isView(value)) {
    return Array.from(value as unknown as ArrayLike<number>, (entry) => (Number.isFinite(entry) ? Number(entry) : 0));
  }

  return [];
}

function toVectors(result: unknown): readonly (readonly number[])[] {
  if (!result) {
    return [];
  }

  if (typeof result === 'object' && result !== null && 'tolist' in result && typeof (result as { tolist?: unknown }).tolist === 'function') {
    return toVectors((result as { tolist: () => unknown }).tolist());
  }

  if (Array.isArray(result)) {
    if (result.length === 0) {
      return [];
    }

    if (result.every((entry) => typeof entry === 'number')) {
      return [toNumberArray(result)];
    }

    if (result.every((entry) => ArrayBuffer.isView(entry))) {
      return result.map((entry) => toNumberArray(entry as unknown as ArrayLike<number>));
    }

    return result.flatMap((entry) => {
      const vectors = toVectors(entry);
      return vectors.length > 0 ? vectors : [];
    });
  }

  if (ArrayBuffer.isView(result)) {
    return [toNumberArray(result)];
  }

  return [];
}

function normalizeVectors(vectors: readonly (readonly number[])[]): readonly (readonly number[])[] {
  return vectors.map((vector) => vector.map((value) => (Number.isFinite(value) ? value : 0)));
}

async function defaultLoader(config: LocalEmbeddingConfig): Promise<FeatureExtractionPipeline> {
  const source = resolveEmbeddingSource(config);
  const { pipeline } = await import('@huggingface/transformers');
  const pipelineOptions: Record<string, unknown> = {};

  if (config.device !== undefined) {
    pipelineOptions.device = config.device;
  }

  return (await pipeline('feature-extraction', source, pipelineOptions)) as FeatureExtractionPipeline;
}

export class LocalTransformersEmbeddingProvider implements ContentEmbeddingProvider {
  private pipeline: FeatureExtractionPipeline | null = null;
  private initializationPromise: Promise<void> | null = null;
  private state: LocalEmbeddingProviderState;
  readonly cacheKey: string;

  constructor(
    private readonly config: LocalEmbeddingConfig = {},
    private readonly loader: TransformersLoader = defaultLoader,
  ) {
    this.state = {
      status: 'unavailable',
      modelId: resolveEmbeddingSource(config),
    };
    this.cacheKey = `transformers-feature-extraction:${resolveEmbeddingSource(config)}`;
  }

  async initialize(): Promise<void> {
    if (this.state.status === 'ready' && this.pipeline) {
      return;
    }

    if (this.state.status === 'error' && this.initializationPromise === null) {
      throw new Error(this.state.error ?? 'The local embedding provider failed to initialize.');
    }

    if (this.initializationPromise) {
      return this.initializationPromise;
    }

    this.state = {
      status: 'loading',
      modelId: resolveEmbeddingSource(this.config),
    };

    this.initializationPromise = (async () => {
      try {
        this.pipeline = await this.loader(this.config);
        this.state = {
          status: 'ready',
          modelId: resolveEmbeddingSource(this.config),
        };
      } catch (error) {
        this.pipeline = null;
        this.state = {
          status: 'error',
          modelId: resolveEmbeddingSource(this.config),
          error: describeError(error),
        };
        throw error;
      } finally {
        this.initializationPromise = null;
      }
    })();

    return this.initializationPromise;
  }

  async embed(text: string): Promise<readonly number[]> {
    const normalized = text.trim();
    if (normalized.length === 0) {
      return [];
    }

    await this.initialize();
    if (!this.pipeline) {
      return [];
    }

    const vectors = toVectors(await this.pipeline(normalized, { pooling: 'mean', normalize: true }));
    return vectors[0] ?? [];
  }

  async embedBatch(texts: readonly string[]): Promise<readonly (readonly number[])[]> {
    if (texts.length === 0) {
      return [];
    }

    const trimmed = texts.map((text) => text.trim());
    const nonEmpty = trimmed.filter((text) => text.length > 0);
    if (nonEmpty.length === 0) {
      return texts.map(() => []);
    }

    await this.initialize();
    if (!this.pipeline) {
      return texts.map(() => []);
    }

    const output = await this.pipeline(nonEmpty.length === 1 ? nonEmpty[0] : nonEmpty, { pooling: 'mean', normalize: true });
    const batchVectors = normalizeVectors(toVectors(output));
    if (batchVectors.length === 0) {
      return texts.map(() => []);
    }

    let cursor = 0;
    return trimmed.map((text) => {
      if (text.length === 0) {
        return [];
      }

      const vector = batchVectors[cursor] ?? [];
      cursor += 1;
      return vector;
    });
  }

  async dispose(): Promise<void> {
    this.pipeline = null;
    this.initializationPromise = null;
    this.state = {
      status: 'unavailable',
      modelId: resolveEmbeddingSource(this.config),
    };
  }

  getState(): LocalEmbeddingProviderState {
    return this.state;
  }

  getStatus(): EmbeddingProviderStatus {
    return this.state.status;
  }

  getStatusInfo(): LocalEmbeddingProviderState {
    return { ...this.state };
  }
}

let sharedProvider: LocalTransformersEmbeddingProvider | null = null;

export function getLocalEmbeddingProvider(): LocalTransformersEmbeddingProvider {
  sharedProvider ??= new LocalTransformersEmbeddingProvider();
  return sharedProvider;
}
