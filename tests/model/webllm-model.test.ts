import { describe, it, expect, vi } from 'vitest';
import WebLLMModel from '../../src/model/WebLLMModel';
import type { OffscreenInferenceHost } from '../../src/offscreen/offscreen';
import type { InferenceResponseMessage, InferenceRequestInput } from '../../src/contracts/message-schema';
import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import { ModelError } from '../../src/model/errors';
import { PERSON1_MODEL_ID } from '../../src/shared/constants';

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

  it('retries model preparation once with a fresh worker and preserves both failures', async () => {
    const firstHost: OffscreenInferenceHost = {
      requestInference: vi.fn(),
      prepareModel: vi.fn().mockRejectedValue(Object.assign(new Error('WebLLM model loading failed.'), {
        code: 'MODEL_LOAD_FAILED',
        details: 'GPU device was lost.',
      })),
      cancelInference: vi.fn(),
      dispose: vi.fn(),
      getWorker: () => ({} as Worker),
    };
    const secondHost: OffscreenInferenceHost = {
      requestInference: vi.fn(),
      prepareModel: vi.fn().mockRejectedValue(Object.assign(new Error('WebLLM model loading failed.'), {
        code: 'MODEL_LOAD_FAILED',
        details: 'Out of memory while allocating buffers.',
      })),
      cancelInference: vi.fn(),
      dispose: vi.fn(),
      getWorker: () => ({} as Worker),
    };
    const hostFactory = vi.fn()
      .mockReturnValueOnce(firstHost)
      .mockReturnValueOnce(secondHost);
    const model = new WebLLMModel({}, { hostFactory });
    await model.initialize();

    const outcome = await model.prepare('prepare-1').catch((error: unknown) => error);

    expect(firstHost.prepareModel).toHaveBeenCalledWith('prepare-1', PERSON1_MODEL_ID);
    expect(firstHost.dispose).toHaveBeenCalledOnce();
    expect(secondHost.prepareModel).toHaveBeenCalledWith('prepare-1-fresh-worker-retry', PERSON1_MODEL_ID);
    expect(outcome).toBeInstanceOf(ModelError);
    expect((outcome as Error).message).toContain('Out of memory while allocating buffers.');
    expect((outcome as Error).cause).toBeInstanceOf(Error);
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

  it('requests and returns structured task context for prompt-only workflows', async () => {
    const requestSpy = vi.fn(async (request: InferenceRequestInput) => ({
      type: 'inference/response',
      requestId: request.requestId,
      responseKind: 'task_intent',
      taskIntent: {
        kind: 'EMAIL',
        recipients: 'person@example.com',
        subject: 'Hello',
        message: 'Generated message',
        fields: [],
        submit: true,
        reason: 'Explicit email request.',
      },
      metrics: { modelId: 'person1', inferenceMs: 5 },
    } as InferenceResponseMessage));
    const host: OffscreenInferenceHost = {
      requestInference: requestSpy,
      cancelInference: vi.fn(),
      dispose: vi.fn(),
      getWorker: () => ({} as Worker),
    };
    const model = new WebLLMModel({}, { hostFactory: () => host });
    await model.initialize();

    const intent = await model.generateTaskIntent({
      requestId: 'task-context-1',
      goal: 'Send an email to person@example.com',
      snapshot,
      prompt: 'FINAL TASK PROMPT',
      responseKind: 'task_intent',
    });

    expect(requestSpy).toHaveBeenCalledWith(expect.objectContaining({
      responseKind: 'task_intent',
      prompt: 'FINAL TASK PROMPT',
    }));
    expect(intent).toMatchObject({ kind: 'EMAIL', recipients: 'person@example.com', submit: true });
  });

  it('recreates the worker once when a legacy action response is returned for task context', async () => {
    const firstHost: OffscreenInferenceHost = {
      requestInference: vi.fn(async () => ({
        type: 'inference/response',
        requestId: 'task-context-legacy',
        responseKind: 'action',
        modelAction: { type: 'CLICK', targetId: 'e2' },
        metrics: { modelId: 'person1' },
      } as InferenceResponseMessage)),
      cancelInference: vi.fn(),
      dispose: vi.fn(),
      getWorker: () => ({} as Worker),
    };
    const secondHost: OffscreenInferenceHost = {
      requestInference: vi.fn(async (request: InferenceRequestInput) => ({
        type: 'inference/response',
        requestId: request.requestId,
        responseKind: 'task_intent',
        taskIntent: {
          kind: 'FORM',
          recipients: '',
          subject: '',
          message: '',
          fields: [{ field: 'Age', value: '22' }],
          submit: false,
          reason: 'Mapped the supplied age.',
        },
        metrics: { modelId: 'person1' },
      } as InferenceResponseMessage)),
      cancelInference: vi.fn(),
      dispose: vi.fn(),
      getWorker: () => ({} as Worker),
    };
    const hostFactory = vi.fn()
      .mockReturnValueOnce(firstHost)
      .mockReturnValueOnce(secondHost);
    const model = new WebLLMModel({}, { hostFactory });
    await model.initialize();

    const intent = await model.generateTaskIntent({
      requestId: 'task-context-legacy',
      goal: 'Fill age with 22',
      snapshot,
      responseKind: 'task_intent',
    });

    expect(firstHost.dispose).toHaveBeenCalledTimes(1);
    expect(hostFactory).toHaveBeenCalledTimes(2);
    expect(secondHost.requestInference).toHaveBeenCalledWith(expect.objectContaining({
      requestId: 'task-context-legacy-protocol-retry',
      responseKind: 'task_intent',
    }));
    expect(intent.fields).toEqual([{ field: 'Age', value: '22' }]);
  });

  it('cancels and reports a bounded timeout without rebuilding the worker', async () => {
    vi.useFakeTimers();
    try {
      const requestSpy = vi.fn(async () => new Promise<InferenceResponseMessage>(() => undefined));
      const cancelInference = vi.fn();
      const dispose = vi.fn();
      const host: OffscreenInferenceHost = {
        requestInference: requestSpy,
        cancelInference,
        dispose,
        getWorker: () => ({} as Worker),
      };
      const hostFactory = vi.fn(() => host);
      const model = new WebLLMModel({}, { hostFactory, inferenceTimeoutMs: 1_000 });
      await model.initialize();
      const pending = model.generateTaskPlan({
        requestId: 'plan-timeout',
        goal: 'Write a complete message',
        snapshot,
      }).catch((error: Error) => error);

      await vi.advanceTimersByTimeAsync(1_001);
      const outcome = await pending;
      expect(outcome).toBeInstanceOf(ModelError);
      if (!(outcome instanceof Error)) throw new Error('Expected timeout error.');
      expect(outcome.message).toContain('timed out');
      expect(cancelInference).toHaveBeenCalledWith(expect.any(String), 'Inference timed out.');
      expect(hostFactory).toHaveBeenCalledTimes(1);
      expect(dispose).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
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

  it('requests structured task plans and generated field content', async () => {
    const requestInference = vi.fn(async (request: InferenceRequestInput) => {
      if (request.responseKind === 'task_plan') {
        return {
          type: 'inference/response' as const, requestId: request.requestId, responseKind: 'task_plan' as const,
          taskPlan: { pageMode: 'CONTACT_FORM' as const, steps: [], commit: 'NONE' as const, unresolved: [], reason: 'Plan.' },
          metrics: { modelId: 'person1' },
        };
      }
      return {
        type: 'inference/response' as const, requestId: request.requestId, responseKind: 'generated_content' as const,
        generatedContent: { text: 'Finished message.' }, metrics: { modelId: 'person1' },
      };
    });
    const host: OffscreenInferenceHost = { requestInference, cancelInference: vi.fn(), dispose: vi.fn(), getWorker: () => ({} as Worker) };
    const model = new WebLLMModel({}, { hostFactory: () => host });
    await model.initialize();

    await expect(model.generateTaskPlan({ requestId: 'plan-1', goal: 'Plan', snapshot })).resolves.toMatchObject({ pageMode: 'CONTACT_FORM' });
    await expect(model.generateFieldContent({ requestId: 'content-1', goal: 'Write', snapshot })).resolves.toEqual({ text: 'Finished message.' });
    expect(requestInference).toHaveBeenNthCalledWith(1, expect.objectContaining({ responseKind: 'task_plan' }));
    expect(requestInference).toHaveBeenNthCalledWith(2, expect.objectContaining({ responseKind: 'generated_content' }));
  });

});
