import { describe, it, expect, vi } from 'vitest';
import WebLLMModel from '../../src/model/WebLLMModel';
import type { OffscreenInferenceHost } from '../../src/offscreen/offscreen';
import type { InferenceResponseMessage } from '../../src/contracts/message-schema';
import { ModelError } from '../../src/model/errors';

function makeMockHost(response: Partial<InferenceResponseMessage>): OffscreenInferenceHost {
  const proposedAction = response.proposedAction ?? { action: 'CLICK', target_id: 'btn' };
  const metrics = response.metrics ?? { modelId: 'person1', inferenceMs: 10 };

  return {
    requestInference: async () => ({
      type: 'inference/response',
      requestId: 'r1',
      proposedAction,
      metrics,
    } as InferenceResponseMessage),
    cancelInference: vi.fn(),
    dispose: vi.fn(),
    getWorker: () => ({} as Worker),
  };
}

describe('WebLLMModel adapter', () => {
  it('implements initialize and generate and dispose', async () => {
    const mockHost = makeMockHost({});
    const model = new WebLLMModel({}, { hostFactory: () => mockHost });

    await model.initialize();

    const resp = await model.generate({ task: 'Click the button' });
    expect(typeof resp.text).toBe('string');
    expect(resp.usage).toBeDefined();
    expect(resp.latencyMs).toBeDefined();

    await model.dispose();
  });

  it('initialize is idempotent and hostFactory called once', async () => {
    const createSpy = vi.fn().mockImplementation(() => makeMockHost({}));
    const model = new WebLLMModel({}, { hostFactory: createSpy });

    await model.initialize();
    await model.initialize();

    expect(createSpy).toHaveBeenCalledTimes(1);

    await model.dispose();
  });

  it('initialization failure maps to ModelError', async () => {
    const failingFactory = () => { throw new Error('init failed'); };
    const model = new WebLLMModel({}, { hostFactory: failingFactory });

    await expect(model.initialize()).rejects.toBeInstanceOf(ModelError);
  });

  it('throws generate before initialize', async () => {
    const mockHost = makeMockHost({});
    const model = new WebLLMModel({}, { hostFactory: () => mockHost });

    await expect(model.generate({ task: 'Do stuff' })).rejects.toThrow();
  });

  it('reuses the initialized host for multiple generate calls', async () => {
    const requestSpy = vi.fn().mockImplementation(async () => {
      return {
        type: 'inference/response',
        requestId: 'r1',
        proposedAction: { action: 'CLICK', target_id: 'btn' },
        metrics: { modelId: 'person1', inferenceMs: 5 },
      } as InferenceResponseMessage;
    });

    const host: OffscreenInferenceHost = {
      requestInference: requestSpy,
      cancelInference: vi.fn(),
      dispose: vi.fn(),
      getWorker: () => ({} as Worker),
    };

    const model = new WebLLMModel({}, { hostFactory: () => host });
    await model.initialize();
    await model.generate({ task: 'one' });
    await model.generate({ task: 'two' });

    expect(requestSpy).toHaveBeenCalledTimes(2);

    await model.dispose();
  });

  it('maps invalid requests to ModelError via validation', async () => {
    const mockHost = makeMockHost({});
    const model = new WebLLMModel({}, { hostFactory: () => mockHost });
    await model.initialize();

    await expect(model.generate({ task: '' })).rejects.toThrow();
    await model.dispose();
  });

  it('inference failure maps to ModelError and no fallback', async () => {
    const requestSpy = vi.fn().mockRejectedValue(new Error('worker failed'));

    const host: OffscreenInferenceHost = {
      requestInference: requestSpy,
      cancelInference: vi.fn(),
      dispose: vi.fn(),
      getWorker: () => ({} as Worker),
    };

    const model = new WebLLMModel({}, { hostFactory: () => host });
    await model.initialize();

    await expect(model.generate({ task: 'something' })).rejects.toBeInstanceOf(ModelError);
    // Ensure our mock host was called and no other network code executed.
    expect(requestSpy).toHaveBeenCalledTimes(1);

    await model.dispose();
  });

  it('dispose clears state and generate after dispose throws MODEL_NOT_INITIALIZED', async () => {
    const host = makeMockHost({});
    const model = new WebLLMModel({}, { hostFactory: () => host });

    await model.initialize();
    await model.dispose();

    await expect(model.generate({ task: 'after dispose' })).rejects.toBeInstanceOf(ModelError);
  });
});
