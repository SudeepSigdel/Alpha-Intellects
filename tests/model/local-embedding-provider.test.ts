import { describe, expect, test, vi } from 'vitest';

import {
  DEFAULT_EMBEDDING_MODEL_ID,
  LocalTransformersEmbeddingProvider,
  type LocalEmbeddingConfig,
} from '../../src/model/local-embedding-provider';

type PipelineInput = string | string[];

function createProvider(
  pipeline: (input: PipelineInput, options?: Record<string, unknown>) => Promise<unknown>,
  config: LocalEmbeddingConfig = { modelId: 'test-embedding-model' },
) {
  const loader = vi.fn(async () => pipeline);
  const provider = new LocalTransformersEmbeddingProvider(config, loader);
  return { provider, loader, pipeline };
}

describe('LocalTransformersEmbeddingProvider', () => {
  test('initializes once and reuses the loaded pipeline', async () => {
    const pipeline = vi.fn(async (input: PipelineInput, options?: Record<string, unknown>) => {
      expect(options).toEqual({ pooling: 'mean', normalize: true });
      if (Array.isArray(input)) {
        return input.map((text) => [text.length, text.includes('refund') ? 1 : 0]);
      }
      return [[input.length, input.includes('refund') ? 1 : 0]];
    });
    const { provider, loader } = createProvider(pipeline);

    await provider.initialize();
    await provider.initialize();

    expect(loader).toHaveBeenCalledOnce();
    expect(provider.getState().status).toBe('ready');
  });

  test('reports loading status while initialization is pending and ready after it resolves', async () => {
    let resolveLoader!: (value: (input: PipelineInput, options?: Record<string, unknown>) => Promise<unknown>) => void;
    const loader = vi.fn(() => new Promise<(input: PipelineInput, options?: Record<string, unknown>) => Promise<unknown>>((resolve) => {
      resolveLoader = resolve;
    }));
    const provider = new LocalTransformersEmbeddingProvider({ modelId: 'test-embedding-model' }, loader);

    const pending = provider.initialize();
    expect(provider.getStatusInfo()).toMatchObject({
      status: 'loading',
      modelId: 'test-embedding-model',
    });

    resolveLoader(async (input: PipelineInput) => (Array.isArray(input) ? input.map(() => [1, 0]) : [[1, 0]]));
    await pending;

    expect(provider.getStatusInfo()).toMatchObject({
      status: 'ready',
      modelId: 'test-embedding-model',
    });
  });

  test('embeds single texts and batches deterministically', async () => {
    const pipeline = vi.fn(async (input: PipelineInput) => {
      if (Array.isArray(input)) {
        return input.map((text) => [text.length, text.includes('refund') ? 1 : 0]);
      }
      return [[input.length, input.includes('refund') ? 1 : 0]];
    });
    const { provider } = createProvider(pipeline);

    const single = await provider.embed('refund policy');
    const batch = await provider.embedBatch(['shipping policy', '', 'refund deadline']);

    expect(single).toEqual([13, 1]);
    expect(batch).toEqual([
      [15, 0],
      [],
      [15, 1],
    ]);
    expect(pipeline).toHaveBeenCalledTimes(2);
  });

  test('returns an empty vector for empty text without loading the runtime', async () => {
    const { provider, loader } = createProvider(vi.fn(async () => []));

    await expect(provider.embed('   ')).resolves.toEqual([]);
    expect(loader).not.toHaveBeenCalled();
    expect(provider.getState().status).toBe('unavailable');
  });

  test('surfaces failed initialization and keeps the failure sticky until disposal', async () => {
    const loader = vi.fn(async () => {
      throw new Error('boom');
    });
    const provider = new LocalTransformersEmbeddingProvider({ modelId: 'test-embedding-model' }, loader);

    await expect(provider.initialize()).rejects.toThrow('boom');
    expect(provider.getState().status).toBe('error');
    expect(provider.getStatusInfo()).toMatchObject({
      status: 'error',
      error: 'boom',
    });

    await expect(provider.embed('refund')).rejects.toThrow('boom');
    expect(loader).toHaveBeenCalledOnce();
  });

  test('returns unavailable after disposal', async () => {
    const { provider } = createProvider(vi.fn(async () => []));

    await provider.dispose();

    expect(provider.getStatusInfo()).toMatchObject({
      status: 'unavailable',
      modelId: 'test-embedding-model',
    });
  });

  test('uses a stable cache key and default model id when none is supplied', () => {
    const provider = new LocalTransformersEmbeddingProvider();

    expect(provider.cacheKey).toContain(DEFAULT_EMBEDDING_MODEL_ID);
    expect(provider.getState().modelId).toBe(DEFAULT_EMBEDDING_MODEL_ID);
  });
});

const maybeIntegrationTest = process.env.RUN_EMBEDDING_INTEGRATION === '1' ? test : test.skip;

maybeIntegrationTest('loads a real local embedding model when available', async () => {
  const provider = new LocalTransformersEmbeddingProvider({
    modelId: DEFAULT_EMBEDDING_MODEL_ID,
  });

  await provider.initialize();
  const vector = await provider.embed('refund policy');
  expect(vector.length).toBeGreaterThan(0);
  await provider.dispose();
}, 120_000);
