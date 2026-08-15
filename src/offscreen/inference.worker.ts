import {
  CreateMLCEngine,
  hasModelInCache,
  type InitProgressCallback,
  type MLCEngine,
} from '@mlc-ai/web-llm';
import type {
  InferenceErrorMessage,
  InferenceMetrics,
  InferenceRequestInput,
  InferenceResponseMessage,
  InferenceWorkerMessage,
  ModelReadyMessage,
  ModelStatusResponseMessage,
} from '../contracts/message-schema';
import { MODEL_ACTION_JSON_SCHEMA_STRING } from '../model/action-json-schema';
import { TASK_INTENT_JSON_SCHEMA_STRING } from '../model/task-intent-json-schema';
import { BROWSER_TASK_PLAN_JSON_SCHEMA_STRING, GENERATED_FIELD_CONTENT_JSON_SCHEMA_STRING } from '../model/browser-task-plan-json-schema';
import { createWebLLMConfig } from '../model/webllm-app-config';
import { DEFAULT_INFERENCE_MAX_TOKENS, INFERENCE_MESSAGE_TYPES, PERSON1_MODEL_ID } from '../shared/constants';
import {
  InferenceCancelledError,
  InferenceFailureError,
  MalformedModelOutputError,
  ModelLoadError,
  UnsupportedActionError,
  WebGPUUnavailableError,
} from '../shared/errors';
import { installWindowsWebGPUCompatibility } from './webgpu-compat';
import {
  buildInferencePrompt,
  calculateTokensPerSecond,
  createInferenceErrorMessage,
  createInferenceProgressMessage,
  createInferenceResponseMessage,
  isInferenceCancelMessage,
  isInferenceRequestMessage,
  isModelPrepareRequestMessage,
  isModelStatusRequestMessage,
  isModelUnloadMessage,
  parseProposedAction,
  parseProposedTaskIntent,
  parseProposedTaskPlan,
  parseProposedGeneratedContent,
  serializeInferenceMessage,
} from './inference-shared';

export interface InferenceWorkerRuntimeOptions {
  now?: () => number;
  emit?: (message: InferenceWorkerMessage) => void;
  createEngine?: typeof CreateMLCEngine;
}

export interface InferenceWorkerRuntime {
  handleRequest: (request: InferenceRequestInput) => Promise<InferenceResponseMessage | InferenceErrorMessage>;
  getModelStatus: (requestId: string, modelId?: string) => Promise<ModelStatusResponseMessage>;
  prepareModel: (requestId: string, modelId?: string) => Promise<ModelReadyMessage | InferenceErrorMessage>;
  unloadModel: (requestId: string, modelId: string) => Promise<void>;
  cancelRequest: (requestId: string) => void;
  dispose: () => Promise<void>;
}

type ActiveRequestState = {
  requestId: string;
  modelId: string;
  cancelRequested: boolean;
};

type ChatCompletionResult = {
  choices: Array<{
    message?: {
      content?: string | null;
    } | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
};

const cachedEngines = new Map<string, MLCEngine>();
const cachedEnginePromises = new Map<string, Promise<MLCEngine>>();
const cachedInitMsByModel = new Map<string, number>();
let activeRequest: ActiveRequestState | null = null;

function resolveModelId(modelId?: string): string {
  return modelId && modelId.length > 0 ? modelId : PERSON1_MODEL_ID;
}

function runtimeNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function firstChatContent(
  response: ChatCompletionResult,
): string {
  const choice = response.choices[0];
  return choice?.message?.content?.trim() ?? '';
}

function toInferenceMetrics(
  completion: ChatCompletionResult,
  inferenceMs: number,
  modelId: string,
): InferenceMetrics {
  const completionTokens = completion.usage?.completion_tokens;
  const promptTokens = completion.usage?.prompt_tokens;
  const totalTokens = completion.usage?.total_tokens ?? (
    typeof promptTokens === 'number' && typeof completionTokens === 'number'
      ? promptTokens + completionTokens
      : undefined
  );

  return {
    modelId,
    initMs: cachedInitMsByModel.get(modelId),
    inferenceMs,
    promptTokens,
    completionTokens,
    totalTokens,
    tokensPerSecond: calculateTokensPerSecond(completionTokens, inferenceMs),
  };
}

function isWebGPUAvailable(): boolean {
  return typeof navigator !== 'undefined' && navigator.gpu !== undefined;
}

async function verifyModelResources(modelId: string): Promise<void> {
  const record = createWebLLMConfig(modelId).model_list.find((item) => item.model_id === modelId);
  if (!record) {
    throw new ModelLoadError(`Model record ${modelId} is missing.`);
  }

  const checks = [
    { label: 'bundled model WASM', url: record.model_lib },
    { label: 'model configuration', url: new URL('mlc-chat-config.json', `${record.model.replace(/\/$/, '')}/resolve/main/`).href },
  ];

  for (const check of checks) {
    let response: Response;
    try {
      response = await fetch(check.url);
    } catch (error) {
      throw new ModelLoadError(`${check.label} could not be fetched from ${check.url}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!response.ok) {
      throw new ModelLoadError(`${check.label} returned HTTP ${response.status} from ${check.url}`);
    }
    if (check.label === 'bundled model WASM') {
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength === 0) {
        throw new ModelLoadError(`Bundled model WASM is empty at ${check.url}`);
      }
    } else {
      await response.body?.cancel();
    }
  }
}

async function getEngine(
  requestId: string,
  emit: (message: InferenceWorkerMessage) => void,
  createEngine: typeof CreateMLCEngine,
  now: () => number,
  modelId: string,
): Promise<MLCEngine> {
  installWindowsWebGPUCompatibility();

  if (!isWebGPUAvailable()) {
    throw new WebGPUUnavailableError('navigator.gpu was not found.');
  }

  const cached = cachedEngines.get(modelId);
  if (cached) {
    return cached;
  }

  let promise = cachedEnginePromises.get(modelId);
  if (!promise) {
    const initStartMs = now();
    emit(
      createInferenceProgressMessage(
        requestId,
        'initializing',
        `Initializing WebLLM for ${modelId}.`,
        0,
        0,
        modelId,
      ),
    );

    const initProgressCallback: InitProgressCallback = (report) => {
      emit(
        createInferenceProgressMessage(
          requestId,
          'loading-model',
          report.text,
          report.timeElapsed,
          report.progress,
          modelId,
        ),
      );
    };

    const engineConfig = {
      appConfig: createWebLLMConfig(modelId),
      initProgressCallback,
    };
    const chatOpts = undefined;

    promise = createEngine(modelId, engineConfig, chatOpts).then((engine) => {
      cachedEngines.set(modelId, engine);
      cachedInitMsByModel.set(modelId, now() - initStartMs);
      emit(
        createInferenceProgressMessage(
          requestId,
          'initializing',
          `WebLLM initialized for ${modelId}.`,
          cachedInitMsByModel.get(modelId) ?? 0,
          1,
          modelId,
        ),
      );
      return engine;
    }).catch((error) => {
      cachedEnginePromises.delete(modelId);
      cachedEngines.delete(modelId);
      cachedInitMsByModel.delete(modelId);
      throw new ModelLoadError(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    });
    cachedEnginePromises.set(modelId, promise);
  }

  return promise;
}

async function executeInferenceRequest(
  request: InferenceRequestInput,
  options: InferenceWorkerRuntimeOptions = {},
): Promise<InferenceResponseMessage> {
  const emit = options.emit ?? (() => undefined);
  const createEngine = options.createEngine ?? CreateMLCEngine;
  const now = options.now ?? runtimeNow;
  const requestStartMs = now();
  const modelId = resolveModelId(request.modelId);

  const engine = await getEngine(request.requestId, emit, createEngine, now, modelId);

  if (activeRequest?.requestId === request.requestId && activeRequest.cancelRequested) {
    void engine.interruptGenerate();
    throw new InferenceCancelledError();
  }

  emit(
    createInferenceProgressMessage(
      request.requestId,
      'generating',
      request.responseKind === 'task_plan'
        ? 'Generating a DOM-grounded task plan.'
        : request.responseKind === 'generated_content'
          ? 'Generating final field content.'
          : request.responseKind === 'task_intent'
            ? 'Generating structured task context.'
            : 'Generating a structured action proposal.',
      now() - requestStartMs,
      0.5,
      modelId,
    ),
  );

  try {
    const completion = (await engine.chat.completions.create({
      messages: [
        {
          role: 'system',
          content: 'Return only a single JSON object. Do not include markdown or explanations.',
        },
        {
          role: 'user',
          content: request.prompt ?? buildInferencePrompt(request),
        },
      ],
      temperature: 0.2,
      max_tokens: request.responseKind === 'task_plan' ? 768 : request.responseKind === 'task_intent' ? 512 : request.responseKind === 'generated_content' ? 512 : DEFAULT_INFERENCE_MAX_TOKENS,
      response_format: {
        type: 'json_object',
        schema: request.responseKind === 'task_plan'
          ? BROWSER_TASK_PLAN_JSON_SCHEMA_STRING
          : request.responseKind === 'generated_content'
            ? GENERATED_FIELD_CONTENT_JSON_SCHEMA_STRING
            : request.responseKind === 'task_intent'
              ? TASK_INTENT_JSON_SCHEMA_STRING
              : MODEL_ACTION_JSON_SCHEMA_STRING,
      },
      extra_body: {
        enable_latency_breakdown: true,
      },
    })) as ChatCompletionResult;

    if (activeRequest?.requestId === request.requestId && activeRequest.cancelRequested) {
      void engine.interruptGenerate();
      throw new InferenceCancelledError();
    }

    emit(
      createInferenceProgressMessage(
        request.requestId,
        'parsing',
        'Parsing structured model output.',
        now() - requestStartMs,
        0.9,
        modelId,
      ),
    );

    const rawOutput = firstChatContent(completion);
    if (!rawOutput) {
      throw new MalformedModelOutputError('Model output was empty.');
    }

    const structuredResult = request.responseKind === 'task_plan'
      ? parseProposedTaskPlan(rawOutput)
      : request.responseKind === 'generated_content'
        ? parseProposedGeneratedContent(rawOutput)
        : request.responseKind === 'task_intent'
          ? parseProposedTaskIntent(rawOutput)
          : parseProposedAction(rawOutput);
    const inferenceMs = now() - requestStartMs;
    const metrics = toInferenceMetrics(completion, inferenceMs, modelId);

    emit(
      createInferenceProgressMessage(
        request.requestId,
        'complete',
        'Inference complete.',
        inferenceMs,
        1,
        modelId,
      ),
    );

    return createInferenceResponseMessage(
      request.requestId,
      structuredResult,
      metrics,
      request.responseKind ?? 'action',
    );
  } catch (error) {
    if (activeRequest?.requestId === request.requestId && activeRequest.cancelRequested) {
      void engine.interruptGenerate();
      throw new InferenceCancelledError(error instanceof Error ? error.message : undefined);
    }

    if (error instanceof InferenceCancelledError) {
      throw error;
    }

    if (error instanceof MalformedModelOutputError) {
      throw error;
    }

    if (error instanceof UnsupportedActionError) {
      throw error;
    }

    throw new InferenceFailureError(error instanceof Error ? error.message : 'Inference failed.');
  }
}

export function createInferenceWorkerRuntime(
  options: InferenceWorkerRuntimeOptions = {},
): InferenceWorkerRuntime {
  const emit = options.emit ?? (() => undefined);
  const createEngine = options.createEngine ?? CreateMLCEngine;

  return {
    async getModelStatus(requestId: string, modelId = PERSON1_MODEL_ID): Promise<ModelStatusResponseMessage> {
      const cached = await hasModelInCache(modelId, createWebLLMConfig(modelId));
      return {
        type: INFERENCE_MESSAGE_TYPES.MODEL_STATUS_RESPONSE,
        requestId,
        modelId,
        cached,
      };
    },
    async prepareModel(requestId: string, modelId = PERSON1_MODEL_ID): Promise<ModelReadyMessage | InferenceErrorMessage> {
      try {
        await verifyModelResources(modelId);
        await getEngine(requestId, emit, createEngine, options.now ?? runtimeNow, modelId);
        return {
          type: INFERENCE_MESSAGE_TYPES.MODEL_READY,
          requestId,
          modelId,
          cached: true,
        };
      } catch (error) {
        return createInferenceErrorMessage(requestId, error);
      }
    },
    async unloadModel(requestId: string, modelId: string): Promise<void> {
      const engine = cachedEngines.get(modelId);
      cachedEnginePromises.delete(modelId);
      cachedEngines.delete(modelId);
      cachedInitMsByModel.delete(modelId);
      if (engine) {
        await engine.unload();
      }
      void requestId;
    },
    async handleRequest(request: InferenceRequestInput): Promise<InferenceResponseMessage | InferenceErrorMessage> {
      if (activeRequest) {
        return createInferenceErrorMessage(
          request.requestId,
          new InferenceFailureError('Another inference request is already running.'),
        );
      }

      activeRequest = {
        requestId: request.requestId,
        modelId: resolveModelId(request.modelId),
        cancelRequested: false,
      };

      try {
        return await executeInferenceRequest(request, {
          emit,
          createEngine,
          now: options.now,
        });
      } catch (error) {
        return createInferenceErrorMessage(request.requestId, error);
      } finally {
        activeRequest = null;
      }
    },
    cancelRequest(requestId: string): void {
      if (activeRequest?.requestId === requestId) {
        activeRequest.cancelRequested = true;
        const engine = cachedEngines.get(resolveModelId(activeRequest.modelId));
        if (engine) {
          void engine.interruptGenerate();
        }
      }
    },
    async dispose(): Promise<void> {
      const engines = [...cachedEngines.values()];
      cachedEngines.clear();
      cachedEnginePromises.clear();
      cachedInitMsByModel.clear();
      for (const engine of engines) {
        await engine.unload();
      }
      activeRequest = null;
    },
  };
}

export function inferenceRequestMessageToInput(
  message: InferenceRequestInput,
): InferenceRequestInput {
  return {
    requestId: message.requestId,
    goal: message.goal,
    snapshot: message.snapshot,
    taskContext: message.taskContext,
    prompt: message.prompt,
    responseKind: message.responseKind,
  };
}

function postWorkerMessage(message: InferenceWorkerMessage): void {
  if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    self.postMessage(serializeInferenceMessage(message));
  }
}

if (typeof DedicatedWorkerGlobalScope !== 'undefined' && self instanceof DedicatedWorkerGlobalScope) {
  const runtime = createInferenceWorkerRuntime({
    emit: postWorkerMessage,
  });

  self.addEventListener('message', async (event: MessageEvent<unknown>) => {
    const message = event.data;

    if (isInferenceRequestMessage(message)) {
      const response = await runtime.handleRequest(inferenceRequestMessageToInput(message));
      postWorkerMessage(response);
      return;
    }

    if (isModelStatusRequestMessage(message)) {
      try {
        postWorkerMessage(await runtime.getModelStatus(message.requestId));
      } catch (error) {
        postWorkerMessage(createInferenceErrorMessage(message.requestId, error));
      }
      return;
    }

    if (isModelPrepareRequestMessage(message)) {
      postWorkerMessage(await runtime.prepareModel(message.requestId, message.modelId));
      return;
    }

    if (isModelUnloadMessage(message)) {
      await runtime.unloadModel(message.requestId, message.modelId);
      postWorkerMessage({ type: INFERENCE_MESSAGE_TYPES.MODEL_READY, requestId: message.requestId, modelId: message.modelId, cached: true });
      return;
    }

    if (isInferenceCancelMessage(message)) {
      runtime.cancelRequest(message.requestId);
    }
  });
}

export { createInferenceRequestMessage } from './inference-shared';
