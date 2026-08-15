import { afterEach, expect, test, vi } from 'vitest';

import { LocalModelManager } from '../../src/model/local-model-manager';
import type { InferenceProgressMessage } from '../../src/contracts/message-schema';
import type WebLLMModel from '../../src/model/WebLLMModel';

function createModelMock(cached: boolean) {
  return {
    initialize: vi.fn().mockResolvedValue(undefined),
    isModelCached: vi.fn().mockResolvedValue(cached),
    prepare: vi.fn().mockResolvedValue(undefined),
    unloadModel: vi.fn().mockResolvedValue(undefined),
    generateTaskIntent: vi.fn().mockResolvedValue({
      kind: 'ACTION', recipients: '', subject: '', message: '', fields: [], submit: false, reason: 'Action task.',
    }),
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


test('restores ready state when task-context inference fails after initialization', async () => {
  vi.stubGlobal('navigator', { gpu: {} });
  const model = createModelMock(true);
  vi.mocked(model.generateTaskIntent).mockRejectedValue(new Error('inference failed'));
  const manager = new LocalModelManager(model);
  await manager.prepare();

  await expect(manager.inferTaskIntent({
    requestId: 'task-1',
    goal: 'Fill a form',
    snapshot: { snapshotId: 's1', url: 'https://example.test', title: 'Form', elements: [] },
    responseKind: 'task_intent',
  })).rejects.toThrow('inference failed');

  expect(manager.getState()).toMatchObject({
    status: 'ready',
    progress: 1,
  });
});


test('forwards every inference progress phase to active subscribers', () => {
  vi.stubGlobal('navigator', { gpu: {} });
  const manager = new LocalModelManager(createModelMock(true));
  const listener = vi.fn();
  const unsubscribe = manager.subscribeInferenceProgress(listener);
  const progress: InferenceProgressMessage = {
    type: 'inference/progress', requestId: 'request-1', phase: 'generating', text: 'Generating.', timeElapsed: 12,
  };

  (manager as unknown as { handleProgress(message: InferenceProgressMessage): void }).handleProgress(progress);
  expect(listener).toHaveBeenCalledWith(progress);
  unsubscribe();
  (manager as unknown as { handleProgress(message: InferenceProgressMessage): void }).handleProgress({ ...progress, phase: 'complete' });
  expect(listener).toHaveBeenCalledTimes(1);
});

test('selecting a different model switches cache status and metadata', async () => {
  vi.stubGlobal('navigator', { gpu: {} });
  const model = createModelMock(false);
  vi.mocked(model.isModelCached).mockResolvedValue(false);
  const manager = new LocalModelManager(model);

  await manager.selectModel('Qwen3-0.6B-q4f16_1-MLC');

  expect(manager.getSelectedModelId()).toBe('Qwen3-0.6B-q4f16_1-MLC');
  expect(manager.getState()).toMatchObject({
    status: 'not-downloaded',
    modelId: 'Qwen3-0.6B-q4f16_1-MLC',
    requiredVramMb: 1403,
  });
  expect(model.isModelCached).toHaveBeenCalledWith(expect.stringMatching(/^model-status-/), 'Qwen3-0.6B-q4f16_1-MLC');
});

test('selecting an already selected model is a no-op', async () => {
  vi.stubGlobal('navigator', { gpu: {} });
  const model = createModelMock(false);
  const manager = new LocalModelManager(model);
  await manager.selectModel('Qwen3-0.6B-q4f16_1-MLC');

  const cachedCalls = vi.mocked(model.isModelCached).mock.calls.length;
  await manager.selectModel('Qwen3-0.6B-q4f16_1-MLC');

  expect(vi.mocked(model.isModelCached).mock.calls.length).toBe(cachedCalls);
});

test('persists the selected model id to chrome storage', async () => {
  vi.stubGlobal('navigator', { gpu: {} });
  const storage = { local: { set: vi.fn().mockResolvedValue(undefined), get: vi.fn().mockResolvedValue({}) } };
  vi.stubGlobal('chrome', { storage });
  const manager = new LocalModelManager(createModelMock(false));

  await manager.selectModel('Phi-4-mini-instruct-q4f16_1-MLC');

  expect(storage.local.set).toHaveBeenCalledWith({
    localModelPreferences: { modelId: 'Phi-4-mini-instruct-q4f16_1-MLC' },
  });
});

test('reads the stored model preference on check', async () => {
  vi.stubGlobal('navigator', { gpu: {} });
  const storage = {
    local: {
      set: vi.fn().mockResolvedValue(undefined),
      get: vi.fn().mockResolvedValue({ localModelPreferences: { modelId: 'Qwen3-1.7B-q4f16_1-MLC' } }),
    },
  };
  vi.stubGlobal('chrome', { storage });
  const model = createModelMock(true);
  const manager = new LocalModelManager(model);

  await manager.check();

  expect(manager.getSelectedModelId()).toBe('Qwen3-1.7B-q4f16_1-MLC');
  expect(model.isModelCached).toHaveBeenCalledWith(expect.stringMatching(/^model-status-/), 'Qwen3-1.7B-q4f16_1-MLC');
});
