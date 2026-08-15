import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CreateMLCEngine,
  CreateWebWorkerMLCEngine,
  prebuiltAppConfig,
  type ChatCompletionRequest,
  type InitProgressCallback,
  type InitProgressReport,
} from '@mlc-ai/web-llm';
import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import type {
  InferenceProgressMessage,
  InferenceRequestInput,
} from '../../src/contracts/message-schema';
import { ALLOWED_ACTIONS } from '../../src/contracts/action-schema';
import { MODEL_ACTION_JSON_SCHEMA_STRING } from '../../src/model/action-json-schema';
import { TASK_INTENT_JSON_SCHEMA_STRING } from '../../src/model/task-intent-json-schema';
import { BROWSER_TASK_PLAN_JSON_SCHEMA_STRING, GENERATED_FIELD_CONTENT_JSON_SCHEMA_STRING } from '../../src/model/browser-task-plan-json-schema';
import {
  buildInferencePrompt,
  calculateTokensPerSecond,
  createInferenceRequestMessage,
  parseModelAction,
  serializeInferenceMessage,
} from '../../src/offscreen/inference-shared';
import { createInferenceWorkerRuntime, inferenceRequestMessageToInput } from '../../src/offscreen/inference.worker';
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

const snapshot: DOMSnapshot = {
  snapshotId: 'snapshot-1',
  url: 'https://example.test/form',
  title: 'Example form',
  elements: [
    { id: 'e1', tag: 'input', label: 'Email', type: 'email', name: 'email' },
    { id: 'e2', tag: 'button', text: 'Apply now' },
  ],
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

  it('builds a prompt that instructs the model to return one strict JSON object', () => {
    const prompt = buildInferencePrompt(request);

    expect(prompt).toContain('Return exactly one JSON object.');
    expect(prompt).toContain('Do not return markdown, code fences, explanations, or any text outside the JSON object.');
    expect(prompt).toContain('Only use the allowed action types: CLICK, TYPE, SELECT, SCROLL, NAVIGATE.');
    expect(prompt).toContain('CLICK: {"type":"CLICK","targetId":"<element id>"}');
    expect(prompt).toContain('NAVIGATE: {"type":"NAVIGATE","url":"<url>"}');
    expect(prompt).toContain('Do not generate version, requestId, or snapshotId.');
    expect(prompt).toContain('Never invent names, emails, phone numbers, addresses, dates, credentials, or other form values.');
    expect(prompt).toContain('TYPE only text that the user explicitly supplied in the task.');
    expect(prompt).not.toContain('Alex Morgan');
    expect(prompt).not.toContain('Sample value');
  });

  it('passes an explicitly supplied final prompt to the model unchanged', async () => {
    enableWebGPU();
    const createCompletion = vi.fn(async (completionRequest: ChatCompletionRequest) => {
      expect(completionRequest.messages).toBeDefined();
      return {
        choices: [{ message: { content: '{"type":"CLICK","targetId":"e2"}' } }],
        usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
      };
    });
    const runtime = createInferenceWorkerRuntime({
      createEngine: vi.fn(async () => ({
        chat: { completions: { create: createCompletion } },
        interruptGenerate: vi.fn(),
        unload: vi.fn(),
      })) as unknown as typeof CreateMLCEngine,
    });

    const exactPrompt = 'EXACT PROMPT FROM action-prompt.ts';
    const response = await runtime.handleRequest({ ...request, prompt: exactPrompt });

    expect(response.type).toBe(INFERENCE_MESSAGE_TYPES.RESPONSE);
    expect(createCompletion).toHaveBeenCalledWith(expect.objectContaining({
      messages: [
        expect.objectContaining({ role: 'system' }),
        { role: 'user', content: exactPrompt },
      ],
      response_format: {
        type: 'json_object',
        schema: MODEL_ACTION_JSON_SCHEMA_STRING,
      },
    }));

    const completionRequest = createCompletion.mock.calls[0]?.[0];
    expect(typeof completionRequest?.response_format?.schema).toBe('string');
    expect(() => JSON.parse(completionRequest?.response_format?.schema ?? '')).not.toThrow();
  });

  it('parses a valid model action from JSON', () => {
    const action = parseModelAction('{"type":"CLICK","targetId":"e2"}');

    expect(action).toEqual({
      type: 'CLICK',
      targetId: 'e2',
    });
  });

  it('rejects markdown-wrapped model output', () => {
    expect(() => parseModelAction('```json\n{"type":"CLICK","targetId":"e2"}\n```')).toThrow();
  });

  it('rejects unsupported actions', () => {
    expect(() => parseModelAction('{"type":"UPLOAD","targetId":"e1"}')).toThrow(/unsupported action/i);
  });

  it('rejects invalid JSON output', () => {
    expect(() => parseModelAction('not json at all')).toThrow();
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

  it('produces a structured model action from a fake WebLLM engine', async () => {
    enableWebGPU();

    const progressReports: unknown[] = [];
    const fakeEngine = {
      chat: {
        completions: {
          create: vi.fn(async () => ({
            choices: [
              {
                message: {
                  content: '{"type":"SELECT","targetId":"e2","value":"Apply now"}',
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
    expect(response.modelAction).toEqual({
      type: 'SELECT',
      targetId: 'e2',
      value: 'Apply now',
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

  it('preserves task_intent at the actual worker message-to-runtime boundary', () => {
    const message = createInferenceRequestMessage({
      ...request,
      responseKind: 'task_intent',
      prompt: 'FINAL TASK CONTEXT PROMPT',
    });

    expect(inferenceRequestMessageToInput(message)).toEqual({
      requestId: request.requestId,
      goal: request.goal,
      snapshot,
      taskContext: undefined,
      prompt: 'FINAL TASK CONTEXT PROMPT',
      responseKind: 'task_intent',
      modelId: undefined,
    });
  });

  it('uses the task-context grammar and returns structured prompt-only email context', async () => {
    enableWebGPU();
    const createCompletion = vi.fn(async (completionRequest: ChatCompletionRequest) => {
      expect(completionRequest.max_tokens).toBe(512);
      expect(completionRequest.response_format).toEqual({
        type: 'json_object',
        schema: TASK_INTENT_JSON_SCHEMA_STRING,
      });
      return {
        choices: [{
          message: {
            content: JSON.stringify({
              kind: 'EMAIL',
              recipients: 'person@example.com',
              subject: 'Release ready',
              message: 'The release is ready.',
              fields: [],
              submit: true,
              reason: 'Explicit send request.',
            }),
          },
        }],
      };
    });
    const runtime = createInferenceWorkerRuntime({
      createEngine: vi.fn(async () => ({
        chat: { completions: { create: createCompletion } },
        interruptGenerate: vi.fn(),
        unload: vi.fn(),
      })) as unknown as typeof CreateMLCEngine,
    });

    const response = await runtime.handleRequest({
      ...request,
      responseKind: 'task_intent',
      prompt: 'FINAL TASK CONTEXT PROMPT',
    });

    expect(response.type).toBe(INFERENCE_MESSAGE_TYPES.RESPONSE);
    if (response.type !== INFERENCE_MESSAGE_TYPES.RESPONSE) throw new Error('Expected response.');
    expect(response.responseKind).toBe('task_intent');
    expect(response.taskIntent).toMatchObject({
      kind: 'EMAIL',
      recipients: 'person@example.com',
      submit: true,
    });
    expect(response.modelAction).toBeUndefined();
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
                    content: '{"type":"UPLOAD","targetId":"e2"}',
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
            content: '{"type":"CLICK","targetId":"e1"}',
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

  it('rejects a worker response that does not match its declared structured-output contract', async () => {
    const worker = new FakeWorker();
    const host = createOffscreenInferenceHost({ workerFactory: () => worker as unknown as Worker });
    const pending = host.requestInference({
      ...request,
      responseKind: 'task_intent',
    });

    worker.emitMessage({
      type: INFERENCE_MESSAGE_TYPES.RESPONSE,
      requestId: request.requestId,
      responseKind: 'task_intent',
      modelAction: { type: 'CLICK', targetId: 'e2' },
      metrics: { modelId: PERSON1_MODEL_ID },
    });

    await expect(pending).rejects.toMatchObject({ code: 'WORKER_FAILURE' });
    host.dispose();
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
      modelAction: {
        type: 'CLICK',
        targetId: 'e2',
      },
      metrics: {
        modelId: PERSON1_MODEL_ID,
        inferenceMs: 42,
      },
    });

    await expect(requestPromise).resolves.toEqual({
      type: INFERENCE_MESSAGE_TYPES.RESPONSE,
      requestId: 'req-123',
      modelAction: {
        type: 'CLICK',
        targetId: 'e2',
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

  it('uses the task-plan grammar and returns a DOM-grounded browser task plan', async () => {
    enableWebGPU();
    const createCompletion = vi.fn(async (completionRequest: ChatCompletionRequest) => {
      expect(completionRequest.response_format).toEqual({ type: 'json_object', schema: BROWSER_TASK_PLAN_JSON_SCHEMA_STRING });
      return { choices: [{ message: { content: JSON.stringify({
        pageMode: 'CONTACT_FORM',
        steps: [{ operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write an invitation.' }],
        commit: 'SUBMIT', unresolved: [], reason: 'Contact form task.',
      }) } }] };
    });
    const runtime = createInferenceWorkerRuntime({
      createEngine: vi.fn(async () => ({ chat: { completions: { create: createCompletion } }, interruptGenerate: vi.fn(), unload: vi.fn() })) as unknown as typeof CreateMLCEngine,
    });
    const response = await runtime.handleRequest({ ...request, responseKind: 'task_plan', prompt: 'TASK PLAN PROMPT' });
    expect(response.type).toBe(INFERENCE_MESSAGE_TYPES.RESPONSE);
    if (response.type !== INFERENCE_MESSAGE_TYPES.RESPONSE) throw new Error('Expected response.');
    expect(response.responseKind).toBe('task_plan');
    expect(response.taskPlan).toMatchObject({ pageMode: 'CONTACT_FORM', commit: 'SUBMIT' });
  });

  it('uses the generated-content grammar and returns only final field text', async () => {
    enableWebGPU();
    const createCompletion = vi.fn(async (completionRequest: ChatCompletionRequest) => {
      expect(completionRequest.response_format).toEqual({ type: 'json_object', schema: GENERATED_FIELD_CONTENT_JSON_SCHEMA_STRING });
      return { choices: [{ message: { content: JSON.stringify({ text: 'You are warmly invited.' }) } }] };
    });
    const runtime = createInferenceWorkerRuntime({
      createEngine: vi.fn(async () => ({ chat: { completions: { create: createCompletion } }, interruptGenerate: vi.fn(), unload: vi.fn() })) as unknown as typeof CreateMLCEngine,
    });
    const response = await runtime.handleRequest({ ...request, responseKind: 'generated_content', prompt: 'GENERATE FIELD CONTENT' });
    expect(response.type).toBe(INFERENCE_MESSAGE_TYPES.RESPONSE);
    if (response.type !== INFERENCE_MESSAGE_TYPES.RESPONSE) throw new Error('Expected response.');
    expect(response.responseKind).toBe('generated_content');
    expect(response.generatedContent).toEqual({ text: 'You are warmly invited.' });
  });

  it('keeps a separate engine per model id and unloads on request', async () => {
    enableWebGPU();

    const engine0 = { chat: { completions: { create: vi.fn(async () => ({ choices: [{ message: { content: '{"type":"CLICK","targetId":"e2"}' } }] })) } }, interruptGenerate: vi.fn(), unload: vi.fn() };
    const engine4 = { chat: { completions: { create: vi.fn(async () => ({ choices: [{ message: { content: '{"type":"CLICK","targetId":"e2"}' } }] })) } }, interruptGenerate: vi.fn(), unload: vi.fn() };

    const fakeCreateEngine = vi.fn(async (modelId: string) => {
      if (modelId === 'Qwen3-0.6B-q4f16_1-MLC') return engine0;
      if (modelId === PERSON1_MODEL_ID) return engine4;
      throw new Error(`Unexpected model id ${modelId}`);
    });

    const runtime = createInferenceWorkerRuntime({
      createEngine: fakeCreateEngine as unknown as typeof CreateMLCEngine,
    });

    await runtime.handleRequest({ ...request, modelId: 'Qwen3-0.6B-q4f16_1-MLC' });
    await runtime.handleRequest({ ...request, requestId: 'req-456', modelId: PERSON1_MODEL_ID });
    await runtime.handleRequest({ ...request, requestId: 'req-789', modelId: 'Qwen3-0.6B-q4f16_1-MLC' });

    expect(fakeCreateEngine).toHaveBeenCalledTimes(2);
    expect(engine0.chat.completions.create).toHaveBeenCalledTimes(2);
    expect(engine4.chat.completions.create).toHaveBeenCalledTimes(1);

    await runtime.unloadModel('unload-1', 'Qwen3-0.6B-q4f16_1-MLC');
    expect(engine0.unload).toHaveBeenCalledOnce();

    // After unload, the engine must be recreated on the next request.
    await runtime.handleRequest({ ...request, requestId: 'req-101', modelId: 'Qwen3-0.6B-q4f16_1-MLC' });
    expect(fakeCreateEngine).toHaveBeenCalledTimes(3);

    await runtime.dispose();
    expect(engine4.unload).toHaveBeenCalledOnce();
  });

});
