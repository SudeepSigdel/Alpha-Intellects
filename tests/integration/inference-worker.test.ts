import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CreateMLCEngine,
  CreateWebWorkerMLCEngine,
  prebuiltAppConfig,
  type InitProgressCallback,
  type InitProgressReport,
} from '@mlc-ai/web-llm';
import type { DOMSchema } from '../../src/contracts/dom-schema';
import type {
  InferenceProgressMessage,
  InferenceRequestInput,
} from '../../src/contracts/message-schema';
import {
  ALLOWED_ACTIONS,
} from '../../src/contracts/action-schema';
import {
  buildInferencePrompt,
  calculateTokensPerSecond,
  createInferenceRequestMessage,
  parseProposedAction,
  serializeInferenceMessage,
} from '../../src/offscreen/inference-shared';
import { createInferenceWorkerRuntime } from '../../src/offscreen/inference.worker';
import {
  bootstrapOffscreenDocument,
  createOffscreenInferenceHost,
} from '../../src/offscreen/offscreen';
import {
  INFERENCE_MESSAGE_TYPES,
  PERSON1_MODEL_ID,
} from '../../src/shared/constants';

class FakeWorker {
  public readonly posted: unknown[] = [];
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; message?: string }) => void>>();

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  addEventListener(type: string, listener: (event: { data?: unknown; message?: string }) => void): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)?.add(listener);
  }

  removeEventListener(type: string, listener: (event: { data?: unknown; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  terminate(): void {
    this.posted.push({ type: 'terminated' });
  }

  emitMessage(data: unknown): void {
    for (const listener of this.listeners.get('message') ?? []) {
      listener({ data });
    }
  }

  emitError(message: string): void {
    for (const listener of this.listeners.get('error') ?? []) {
      listener({ message });
    }
  }
}

const snapshot: DOMSchema = {
  page_title: 'Example form',
  page_url: 'https://example.test/form',
  elements: [
    { id: 'e1', type: 'input', label: 'Email', input_type: 'email', value: '' },
    { id: 'e2', type: 'button', label: 'Apply now' },
  ],
  snapshot_version: 'v1',
};

const request: InferenceRequestInput = {
  requestId: 'req-123',
  goal: 'Fill out the email field',
  snapshot,
};

function enableWebGPU(): void {
  vi.stubGlobal('navigator', { gpu: {} });
}

function createDeferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });
  return { promise, resolve };
}

describe('Person 1 inference slice', () => {
  afterEach(async () => {
    await createInferenceWorkerRuntime().dispose();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exposes the installed WebLLM API surface and the planned model id', () => {
    expect(typeof CreateMLCEngine).toBe('function');
    expect(typeof CreateWebWorkerMLCEngine).toBe('function');
    expect(Array.isArray(prebuiltAppConfig.model_list)).toBe(true);
    expect(prebuiltAppConfig.model_list.some((model) => model.model_id === PERSON1_MODEL_ID)).toBe(true);

    const reports: InitProgressReport[] = [];
    const callback: InitProgressCallback = (report) => {
      reports.push(report);
    };

    callback({ progress: 0.25, timeElapsed: 125, text: 'Loading' });

    expect(reports).toEqual([
      {
        progress: 0.25,
        timeElapsed: 125,
        text: 'Loading',
      },
    ]);
  });

  it('builds a prompt from the goal and DOM snapshot', () => {
    const prompt = buildInferencePrompt(request);

    expect(prompt).toContain('Fill out the email field');
    expect(prompt).toContain('Example form');
    expect(prompt).toContain('https://example.test/form');
    expect(prompt).toContain('"id": "e1"');
    expect(prompt).toContain('Allowed action values are CLICK, TYPE, SELECT, SCROLL, and NAVIGATE.');
    expect(prompt).not.toContain('allowed_capabilities');
    expect(prompt).not.toContain('denied_capabilities');
  });

  it('parses a valid proposed action from JSON', () => {
    const action = parseProposedAction(
      '{"action":"click","target_id":"e2","reasoning":"Open the form"}',
    );

    expect(action).toEqual({
      action: 'CLICK',
      target_id: 'e2',
      reasoning: 'Open the form',
    });
  });

  it('rejects unsupported actions', () => {
    expect(() => parseProposedAction('{"action":"UPLOAD","target_id":"e1"}')).toThrow(/unsupported action/i);
  });

  it('rejects invalid JSON output', () => {
    expect(() => parseProposedAction('not json at all')).toThrow(/could not be parsed|not valid json/i);
  });

  it('calculates tokens per second from inference timing', () => {
    expect(calculateTokensPerSecond(30, 1500)).toBeCloseTo(20);
    expect(calculateTokensPerSecond(undefined, 1500)).toBeUndefined();
  });

  it('serializes inference request messages as plain JSON', () => {
    const message = serializeInferenceMessage(createInferenceRequestMessage(request));
    const roundTripped = JSON.parse(JSON.stringify(message)) as typeof message;

    expect(roundTripped).toEqual(message);
    expect(roundTripped.type).toBe(INFERENCE_MESSAGE_TYPES.REQUEST);
    expect(roundTripped.requestId).toBe('req-123');
  });

  it('produces a structured ProposedAction from a fake WebLLM engine', async () => {
    enableWebGPU();

    const progressReports: unknown[] = [];
    const fakeEngine = {
      chat: {
        completions: {
          create: vi.fn(async () => ({
            choices: [
              {
                message: {
                  content: '{"action":"SELECT","target_id":"e2","reasoning":"Choose the visible option"}',
                },
              },
            ],
            usage: {
              prompt_tokens: 20,
              completion_tokens: 12,
              total_tokens: 32,
            },
          })),
        },
      },
      interruptGenerate: vi.fn(),
      unload: vi.fn(),
    };

    const fakeCreateEngine = vi.fn(async (modelId, engineConfig, chatOpts) => {
      expect(modelId).toBe(PERSON1_MODEL_ID);
      expect(chatOpts).toBeUndefined();
      expect(typeof engineConfig.initProgressCallback).toBe('function');
      engineConfig.initProgressCallback?.({
        progress: 0.6,
        timeElapsed: 250,
        text: 'Downloading model',
      });
      return fakeEngine;
    });

    const runtime = createInferenceWorkerRuntime({
      createEngine: fakeCreateEngine as unknown as typeof CreateMLCEngine,
      emit: (message) => progressReports.push(message),
      now: (() => {
        let value = 0;
        return () => {
          value += 100;
          return value;
        };
      })(),
    });

    const response = await runtime.handleRequest(request);

    expect(fakeCreateEngine).toHaveBeenCalledTimes(1);
    expect(response.type).toBe(INFERENCE_MESSAGE_TYPES.RESPONSE);
    if (response.type !== INFERENCE_MESSAGE_TYPES.RESPONSE) {
      throw new Error('Expected a response message.');
    }
    expect(response.proposedAction).toEqual({
      action: 'SELECT',
      target_id: 'e2',
      reasoning: 'Choose the visible option',
    });
    expect(response.metrics.modelId).toBe(PERSON1_MODEL_ID);
    expect(response.metrics.promptTokens).toBe(20);
    expect(response.metrics.completionTokens).toBe(12);
    expect(response.metrics.totalTokens).toBe(32);
    expect(response.metrics.initMs).toBeGreaterThan(0);
    expect(response.metrics.inferenceMs).toBeGreaterThan(0);
    expect(response.metrics.tokensPerSecond).toBeGreaterThan(0);
    expect(progressReports.some((message) => (
      typeof message === 'object' &&
      message !== null &&
      'type' in message &&
      (message as { type?: string }).type === INFERENCE_MESSAGE_TYPES.PROGRESS &&
      'timeElapsed' in message
    ))).toBe(true);
  });

  it('rejects malformed model output as a controlled error', async () => {
    enableWebGPU();

    const runtime = createInferenceWorkerRuntime({
      createEngine: vi.fn(async () => ({
        chat: {
          completions: {
            create: vi.fn(async () => ({
              choices: [{ message: { content: 'this is not json' } }],
            })),
          },
        },
        interruptGenerate: vi.fn(),
        unload: vi.fn(),
      })) as unknown as typeof CreateMLCEngine,
      now: (() => {
        let value = 0;
        return () => {
          value += 100;
          return value;
        };
      })(),
    });

    const response = await runtime.handleRequest(request);

    expect(response.type).toBe(INFERENCE_MESSAGE_TYPES.ERROR);
    if (response.type !== INFERENCE_MESSAGE_TYPES.ERROR) {
      throw new Error('Expected an error message.');
    }
    expect(response.error.code).toBe('MALFORMED_MODEL_OUTPUT');
  });

  it('rejects unsupported model actions as a controlled error', async () => {
    enableWebGPU();

    const runtime = createInferenceWorkerRuntime({
      createEngine: vi.fn(async () => ({
        chat: {
          completions: {
            create: vi.fn(async () => ({
              choices: [
                {
                  message: {
                    content: '{"action":"UPLOAD","target_id":"e2"}',
                  },
                },
              ],
            })),
          },
        },
        interruptGenerate: vi.fn(),
        unload: vi.fn(),
      })) as unknown as typeof CreateMLCEngine,
      now: (() => {
        let value = 0;
        return () => {
          value += 100;
          return value;
        };
      })(),
    });

    const response = await runtime.handleRequest(request);

    expect(response.type).toBe(INFERENCE_MESSAGE_TYPES.ERROR);
    if (response.type !== INFERENCE_MESSAGE_TYPES.ERROR) {
      throw new Error('Expected an error message.');
    }
    expect(response.error.code).toBe('UNSUPPORTED_ACTION');
  });

  it('interrupts the active generation when cancelled', async () => {
    enableWebGPU();

    const deferred = createDeferred<{
      choices: Array<{ message: { content: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    }>();
    const fakeEngine = {
      chat: {
        completions: {
          create: vi.fn(async () => deferred.promise),
        },
      },
      interruptGenerate: vi.fn(),
      unload: vi.fn(),
    };

    const runtime = createInferenceWorkerRuntime({
      createEngine: vi.fn(async () => fakeEngine) as unknown as typeof CreateMLCEngine,
      now: (() => {
        let value = 0;
        return () => {
          value += 100;
          return value;
        };
      })(),
    });

    const requestPromise = runtime.handleRequest(request);
    await Promise.resolve();

    runtime.cancelRequest(request.requestId);
    deferred.resolve({
      choices: [
        {
          message: {
            content: '{"action":"CLICK","target_id":"e1"}',
          },
        },
      ],
      usage: {
        prompt_tokens: 1,
        completion_tokens: 1,
        total_tokens: 2,
      },
    });

    const response = await requestPromise;

    expect(fakeEngine.interruptGenerate).toHaveBeenCalled();
    expect(response.type).toBe(INFERENCE_MESSAGE_TYPES.ERROR);
    if (response.type !== INFERENCE_MESSAGE_TYPES.ERROR) {
      throw new Error('Expected an error message.');
    }
    expect(response.error.code).toBe('REQUEST_CANCELLED');
  });

  it('returns a controlled model load error when the engine cannot initialize', async () => {
    enableWebGPU();

    const runtime = createInferenceWorkerRuntime({
      createEngine: vi.fn(async () => {
        throw new Error('boom');
      }) as unknown as typeof CreateMLCEngine,
    });

    const response = await runtime.handleRequest(request);

    expect(response.type).toBe(INFERENCE_MESSAGE_TYPES.ERROR);
    if (response.type !== INFERENCE_MESSAGE_TYPES.ERROR) {
      throw new Error('Expected an error message.');
    }
    expect(response.error.code).toBe('MODEL_LOAD_FAILED');
  });

  it('forwards worker messages through the offscreen host contract shape', async () => {
    const worker = new FakeWorker();
    const progressMessages: InferenceProgressMessage[] = [];
    const host = createOffscreenInferenceHost({
      workerFactory: () => worker as unknown as Worker,
      onProgress: (message) => {
        progressMessages.push(message);
      },
    });

    const requestPromise = host.requestInference(request);

    expect(worker.posted[0]).toEqual({
      type: INFERENCE_MESSAGE_TYPES.REQUEST,
      requestId: 'req-123',
      goal: 'Fill out the email field',
      snapshot,
      taskContext: undefined,
    });

    worker.emitMessage({
      type: INFERENCE_MESSAGE_TYPES.PROGRESS,
      requestId: 'req-123',
      phase: 'generating',
      text: 'Generating',
      progress: 0.5,
      timeElapsed: 42,
      modelId: PERSON1_MODEL_ID,
    });

    worker.emitMessage({
      type: INFERENCE_MESSAGE_TYPES.RESPONSE,
      requestId: 'req-123',
      proposedAction: {
        action: 'CLICK',
        target_id: 'e2',
        reasoning: 'Open the form',
      },
      metrics: {
        modelId: PERSON1_MODEL_ID,
        inferenceMs: 42,
      },
    });

    await expect(requestPromise).resolves.toEqual({
      type: INFERENCE_MESSAGE_TYPES.RESPONSE,
      requestId: 'req-123',
      proposedAction: {
        action: 'CLICK',
        target_id: 'e2',
        reasoning: 'Open the form',
      },
      metrics: {
        modelId: PERSON1_MODEL_ID,
        inferenceMs: 42,
      },
    });

    expect(progressMessages).toHaveLength(1);
    expect(worker.posted).not.toContainEqual({
      type: INFERENCE_MESSAGE_TYPES.CANCEL,
      requestId: 'req-123',
      reason: undefined,
    });

    host.cancelInference('req-123');
    expect(worker.posted).toContainEqual({
      type: INFERENCE_MESSAGE_TYPES.CANCEL,
      requestId: 'req-123',
      reason: undefined,
    });

    host.dispose();
    expect(ALLOWED_ACTIONS).toContain('CLICK');
  });

  it('boots the offscreen document without throwing when chrome.runtime is present', () => {
    vi.stubGlobal('chrome', {
      runtime: {
        onMessage: {
          addListener: vi.fn(),
        },
      },
    });

    expect(() => bootstrapOffscreenDocument({
      workerFactory: () => new FakeWorker() as unknown as Worker,
    })).not.toThrow();
  });
});
