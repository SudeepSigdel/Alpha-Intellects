import { afterEach, expect, test, vi } from 'vitest';

import { LocalModelManager } from '../../src/model/local-model-manager';
import type WebLLMModel from '../../src/model/WebLLMModel';

function createModelMock(cached: boolean) {
  return {
    initialize: vi.fn().mockResolvedValue(undefined),
    isModelCached: vi.fn().mockResolvedValue(cached),
    prepare: vi.fn().mockResolvedValue(undefined),
  } as unknown as WebLLMModel;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('reports that setup is required when model weights are not cached', async () => {
  vi.stubGlobal('navigator', { gpu: {} });
  const model = createModelMock(false);
  const manager = new LocalModelManager(model);

  const state = await manager.check();

  expect(state.status).toBe('not-downloaded');
  expect(model.initialize).toHaveBeenCalledOnce();
  expect(model.isModelCached).toHaveBeenCalledOnce();
  expect(model.prepare).not.toHaveBeenCalled();
});

test('loads a cached model and marks it ready', async () => {
  vi.stubGlobal('navigator', { gpu: {} });
  const model = createModelMock(true);
  const manager = new LocalModelManager(model);

  const state = await manager.check();

  expect(model.prepare).toHaveBeenCalledOnce();
  expect(state.status).toBe('ready');
  expect(state.progress).toBe(1);
});

test('downloads and prepares the model only once for concurrent setup calls', async () => {
  vi.stubGlobal('navigator', { gpu: {} });
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const model = createModelMock(false);
  vi.mocked(model.prepare).mockReturnValue(pending);
  const manager = new LocalModelManager(model);

  const first = manager.prepare();
  const second = manager.prepare();
  finish();
  await Promise.all([first, second]);

  expect(model.prepare).toHaveBeenCalledOnce();
  expect(manager.getState().status).toBe('ready');
});

test('reports unsupported when WebGPU is unavailable', async () => {
  vi.stubGlobal('navigator', {});
  const model = createModelMock(false);
  const manager = new LocalModelManager(model);

  const state = await manager.check();

  expect(state.status).toBe('unsupported');
  expect(model.initialize).not.toHaveBeenCalled();
});
