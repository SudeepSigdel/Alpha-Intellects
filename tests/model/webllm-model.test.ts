import { describe, it, expect, vi } from 'vitest';
import WebLLMModel from '../../src/model/WebLLMModel';
import type { OffscreenInferenceHost } from '../../src/offscreen/offscreen';
import type { InferenceResponseMessage, InferenceRequestInput } from '../../src/contracts/message-schema';
import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import { ModelError } from '../../src/model/errors';

const snapshot: DOMSnapshot = {
  snapshotId: 's1',
  url: 'https://example.test/form',
  title: 'Example form',
  elements: [
    { id: 'e1', tag: 'input', label: 'Email', type: 'email', name: 'email' },
    { id: 'e2', tag: 'button', text: 'Apply now' },
  ],
};

function makeMockHost(response: Partial<InferenceResponseMessage>): OffscreenInferenceHost {
  const modelAction = response.modelAction ?? { type: 'CLICK', targetId: 'btn' };
  const metrics = response.metrics ?? { modelId: 'person1', inferenceMs: 10 };

  return {
    requestInference: async () => ({
      type: 'inference/response',
      requestId: 'r1',
      modelAction,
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

    const resp = await model.generate({ task: 'Click the button', snapshot });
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
        modelAction: { type: 'CLICK', targetId: 'btn' },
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
    await model.generate({ task: 'one', snapshot });
    await model.generate({ task: 'two', snapshot });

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

    await expect(model.generate({ task: 'something', snapshot })).rejects.toBeInstanceOf(ModelError);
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

  it('forwards the actual snapshot to the inference request', async () => {
    const received: InferenceRequestInput[] = [];
    const requestSpy = vi.fn().mockImplementation(async (request: InferenceRequestInput) => {
      received.push(request);
      return {
        type: 'inference/response',
        requestId: 'r1',
        modelAction: { type: 'CLICK', targetId: 'e2' },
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

    await model.generate({ task: 'Click apply', context: 'PAGE', snapshot });

    expect(requestSpy).toHaveBeenCalledTimes(1);
    expect(received[0].snapshot).toBe(snapshot);
    expect(received[0].goal).toBe('Click apply');
  });

  it('forwards the exact prebuilt action prompt and request contract', async () => {
    const received: InferenceRequestInput[] = [];
    const requestSpy = vi.fn().mockImplementation(async (request: InferenceRequestInput) => {
      received.push(request);
      return {
        type: 'inference/response',
        requestId: request.requestId,
        modelAction: { type: 'CLICK', targetId: 'e2' },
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
    await model.generate({
      task: 'Click apply',
      snapshot,
      prompt: 'EXACT FINAL PROMPT',
      requestId: 'req-exact-prompt',
      taskContext: { allowed_capabilities: ['CLICK'] },
    });

    expect(received[0]).toMatchObject({
      requestId: 'req-exact-prompt',
      goal: 'Click apply',
      snapshot,
      prompt: 'EXACT FINAL PROMPT',
      taskContext: { allowed_capabilities: ['CLICK'] },
    });
    await model.dispose();
  });

  it('does not fabricate an empty snapshot for the inference request', async () => {
    const received: InferenceRequestInput[] = [];
    const requestSpy = vi.fn().mockImplementation(async (request: InferenceRequestInput) => {
      received.push(request);
      return {
        type: 'inference/response',
        requestId: 'r1',
        modelAction: { type: 'CLICK', targetId: 'e2' },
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

    await model.generate({ task: 'Fill the email', snapshot });

    const sentSnapshot = received[0].snapshot;
    expect(sentSnapshot).toBe(snapshot);
    expect(sentSnapshot.snapshotId).toBe('s1');
    expect(sentSnapshot.elements).toEqual([
      { id: 'e1', tag: 'input', label: 'Email', type: 'email', name: 'email' },
      { id: 'e2', tag: 'button', text: 'Apply now' },
    ]);
  });

  it('fails explicitly when a snapshot is missing', async () => {
    const host = makeMockHost({});
    const model = new WebLLMModel({}, { hostFactory: () => host });
    await model.initialize();

    await expect(model.generate({ task: 'Do something', context: 'PAGE' })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await model.dispose();
  });
});
