import {
  CreateMLCEngine,
  type InitProgressCallback,
  type MLCEngine,
} from '@mlc-ai/web-llm';
import type { DOMSchema } from '../contracts/dom-schema';
import type {
  InferenceErrorMessage,
  InferenceMetrics,
  InferenceRequestInput,
  InferenceResponseMessage,
  InferenceWorkerMessage,
} from '../contracts/message-schema';
import { DEFAULT_INFERENCE_MAX_TOKENS, PERSON1_MODEL_ID } from '../shared/constants';
import {
  InferenceCancelledError,
  InferenceFailureError,
  MalformedModelOutputError,
  ModelLoadError,
  UnsupportedActionError,
  WebGPUUnavailableError,
} from '../shared/errors';
import {
  buildInferencePrompt,
  calculateTokensPerSecond,
  createInferenceErrorMessage,
  createInferenceProgressMessage,
  createInferenceResponseMessage,
  isInferenceCancelMessage,
  isInferenceRequestMessage,
  parseProposedAction,
  serializeInferenceMessage,
} from './inference-shared';

export interface InferenceWorkerRuntimeOptions {
  now?: () => number;
  emit?: (message: InferenceWorkerMessage) => void;
  createEngine?: typeof CreateMLCEngine;
}

export interface InferenceWorkerRuntime {
  handleRequest: (request: InferenceRequestInput) => Promise<InferenceResponseMessage | InferenceErrorMessage>;
  cancelRequest: (requestId: string) => void;
  dispose: () => Promise<void>;
}

type ActiveRequestState = {
  requestId: string;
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

let cachedEnginePromise: Promise<MLCEngine> | null = null;
let cachedEngine: MLCEngine | null = null;
let cachedInitMs: number | undefined;
let activeRequest: ActiveRequestState | null = null;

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
): InferenceMetrics {
  const completionTokens = completion.usage?.completion_tokens;
  const promptTokens = completion.usage?.prompt_tokens;
  const totalTokens = completion.usage?.total_tokens ?? (
    typeof promptTokens === 'number' && typeof completionTokens === 'number'
      ? promptTokens + completionTokens
      : undefined
  );

  return {
    modelId: PERSON1_MODEL_ID,
    initMs: cachedInitMs,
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

async function getEngine(
  requestId: string,
  emit: (message: InferenceWorkerMessage) => void,
  createEngine: typeof CreateMLCEngine,
  now: () => number,
): Promise<MLCEngine> {
  if (!isWebGPUAvailable()) {
    throw new WebGPUUnavailableError('navigator.gpu was not found.');
  }

  if (cachedEngine) {
    return cachedEngine;
  }

  if (!cachedEnginePromise) {
    const initStartMs = now();
    emit(
      createInferenceProgressMessage(
        requestId,
        'initializing',
        `Initializing WebLLM for ${PERSON1_MODEL_ID}.`,
        0,
        0,
        PERSON1_MODEL_ID,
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
          PERSON1_MODEL_ID,
        ),
      );
    };

    const engineConfig = {
      initProgressCallback,
    };
    const chatOpts = undefined;

    cachedEnginePromise = createEngine(PERSON1_MODEL_ID, engineConfig, chatOpts).then((engine) => {
      cachedEngine = engine;
      cachedInitMs = now() - initStartMs;
      emit(
        createInferenceProgressMessage(
          requestId,
          'initializing',
          `WebLLM initialized for ${PERSON1_MODEL_ID}.`,
          cachedInitMs,
          1,
          PERSON1_MODEL_ID,
        ),
      );
      return engine;
    }).catch((error) => {
      cachedEnginePromise = null;
      cachedEngine = null;
      cachedInitMs = undefined;
      throw new ModelLoadError(error instanceof Error ? error.message : 'Failed to initialize WebLLM.');
    });
  }

  return cachedEnginePromise;
}

async function executeInferenceRequest(
  request: InferenceRequestInput,
  options: InferenceWorkerRuntimeOptions = {},
): Promise<InferenceResponseMessage> {
  const emit = options.emit ?? (() => undefined);
  const createEngine = options.createEngine ?? CreateMLCEngine;
  const now = options.now ?? runtimeNow;
  const requestStartMs = now();

  const engine = await getEngine(request.requestId, emit, createEngine, now);

  if (activeRequest?.requestId === request.requestId && activeRequest.cancelRequested) {
    void engine.interruptGenerate();
    throw new InferenceCancelledError();
  }

  emit(
    createInferenceProgressMessage(
      request.requestId,
      'generating',
      'Generating a structured action proposal.',
      now() - requestStartMs,
      0.5,
      PERSON1_MODEL_ID,
    ),
  );

  try {
    const completion = (await engine.chat.completions.create({
      messages: [
        {
          role: 'system',
          content: 'Return only a single JSON object describing one proposed browser action.',
        },
        {
          role: 'user',
          content: buildInferencePrompt(request),
        },
      ],
      temperature: 0.2,
      max_tokens: DEFAULT_INFERENCE_MAX_TOKENS,
      response_format: {
        type: 'json_object',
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
        PERSON1_MODEL_ID,
      ),
    );

    const rawOutput = firstChatContent(completion);
    if (!rawOutput) {
      throw new MalformedModelOutputError('Model output was empty.');
    }

    const proposedAction = parseProposedAction(rawOutput);
    const inferenceMs = now() - requestStartMs;
    const metrics = toInferenceMetrics(completion, inferenceMs);

    emit(
      createInferenceProgressMessage(
        request.requestId,
        'complete',
        'Inference complete.',
        inferenceMs,
        1,
        PERSON1_MODEL_ID,
      ),
    );

    return createInferenceResponseMessage(request.requestId, proposedAction, metrics);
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
    async handleRequest(request: InferenceRequestInput): Promise<InferenceResponseMessage | InferenceErrorMessage> {
      if (activeRequest) {
        return createInferenceErrorMessage(
          request.requestId,
          new InferenceFailureError('Another inference request is already running.'),
        );
      }

      activeRequest = {
        requestId: request.requestId,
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
        if (cachedEngine) {
          void cachedEngine.interruptGenerate();
        }
      }
    },
    async dispose(): Promise<void> {
      if (cachedEngine) {
        await cachedEngine.unload();
      }
      cachedEngine = null;
      cachedEnginePromise = null;
      cachedInitMs = undefined;
      activeRequest = null;
    },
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
      const response = await runtime.handleRequest({
        requestId: message.requestId,
        goal: message.goal,
        snapshot: message.snapshot as DOMSchema,
        taskContext: message.taskContext,
      });
      postWorkerMessage(response);
      return;
    }

    if (isInferenceCancelMessage(message)) {
      runtime.cancelRequest(message.requestId);
    }
  });
}

export { createInferenceRequestMessage } from './inference-shared';
