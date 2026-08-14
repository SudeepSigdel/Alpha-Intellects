import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import WebLLMModel from '../../src/model/WebLLMModel';
import type { OffscreenInferenceHost } from '../../src/offscreen/offscreen';
import type { InferenceResponseMessage } from '../../src/contracts/message-schema';

function makeMockHost(response: Partial<InferenceResponseMessage>): OffscreenInferenceHost {
  return {
    requestInference: async () => {
      return {
        type: 'inference/response',
        requestId: 'r1',
        proposedAction: (response as any).proposedAction ?? { action: 'CLICK', target_id: 'btn' },
        metrics: (response as any).metrics ?? { modelId: 'person1', inferenceMs: 10 },
      } as InferenceResponseMessage;
    },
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

  it('throws generate before initialize', async () => {
    const mockHost = makeMockHost({});
    const model = new WebLLMModel({}, { hostFactory: () => mockHost });

    await expect(model.generate({ task: 'Do stuff' })).rejects.toThrow();
  });

  it('reuses the initialized host for multiple generate calls', async () => {
    const mockHost = makeMockHost({});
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
});
