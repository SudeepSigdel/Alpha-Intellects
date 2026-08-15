import {
  INFERENCE_MESSAGE_TYPES,
} from '../shared/constants';
import {
  AegisError,
  WorkerFailureError,
} from '../shared/errors';
import type {
  InferenceCancelMessage,
  InferenceErrorMessage,
  InferenceProgressMessage,
  InferenceRequestInput,
  InferenceResponseMessage,
  InferenceWorkerMessage,
  ModelReadyMessage,
  ModelStatusResponseMessage,
} from '../contracts/message-schema';
import {
  createInferenceRequestMessage,
  createModelPrepareRequestMessage,
  createModelStatusRequestMessage,
  createModelUnloadMessage,
  isInferenceCancelMessage,
  isInferenceErrorMessage,
  isInferenceProgressMessage,
  isInferenceRequestMessage,
  isInferenceResponseMessage,
  isModelReadyMessage,
  isModelStatusResponseMessage,
  serializeInferenceMessage,
} from './inference-shared';

type WorkerLike = Pick<Worker, 'postMessage' | 'addEventListener' | 'removeEventListener' | 'terminate'>;

export interface OffscreenInferenceHostOptions {
  workerFactory?: () => WorkerLike;
  onProgress?: (message: InferenceProgressMessage) => void;
  onMessage?: (message: InferenceWorkerMessage) => void;
}

export interface OffscreenInferenceHost {
  requestInference: (request: InferenceRequestInput) => Promise<InferenceResponseMessage>;
  getModelStatus?: (requestId: string, modelId: string) => Promise<ModelStatusResponseMessage>;
  prepareModel?: (requestId: string, modelId: string) => Promise<ModelReadyMessage>;
  unloadModel?: (requestId: string, modelId: string) => Promise<ModelReadyMessage>;
  cancelInference: (requestId: string, reason?: string) => void;
  dispose: () => void;
  getWorker: () => WorkerLike;
}

function createModuleWorker(): WorkerLike {
  return new Worker(new URL('./inference.worker.ts', import.meta.url), { type: 'module' });
}

function toSerializableErrorShape(error: InferenceErrorMessage['error']): AegisError {
  return new AegisError(error.code, error.message, error.details);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

export function createOffscreenInferenceHost(
  options: OffscreenInferenceHostOptions = {},
): OffscreenInferenceHost {
  const worker = options.workerFactory?.() ?? createModuleWorker();
  const pendingRequests = new Map<
    string,
    {
      resolve: (value: InferenceResponseMessage | ModelStatusResponseMessage | ModelReadyMessage) => void;
      reject: (reason?: unknown) => void;
    }
  >();

  const messageListener = (event: MessageEvent<InferenceWorkerMessage>) => {
    const message = event.data;
    options.onMessage?.(message);

    if (isInferenceProgressMessage(message)) {
      options.onProgress?.(message);
      return;
    }

    if (
      isInferenceResponseMessage(message) ||
      isModelStatusResponseMessage(message) ||
      isModelReadyMessage(message)
    ) {
      const pending = pendingRequests.get(message.requestId);
      if (pending) {
        pending.resolve(serializeInferenceMessage(message));
        pendingRequests.delete(message.requestId);
      }
      return;
    }

    const rawResponse: unknown = event.data;
    if (isObject(rawResponse) && rawResponse.type === INFERENCE_MESSAGE_TYPES.RESPONSE && typeof rawResponse.requestId === 'string') {
      const pending = pendingRequests.get(rawResponse.requestId);
      if (pending) {
        pending.reject(new WorkerFailureError(
          'Inference worker returned a response that does not match the requested structured-output contract.',
        ));
        pendingRequests.delete(rawResponse.requestId);
      }
      return;
    }

    if (isInferenceErrorMessage(message)) {
      const pending = pendingRequests.get(message.requestId);
      if (pending) {
        pending.reject(toSerializableErrorShape(message.error));
        pendingRequests.delete(message.requestId);
      }
    }
  };

  const errorListener = (event: ErrorEvent) => {
    const failure = new WorkerFailureError(event.message);
    for (const pending of pendingRequests.values()) {
      pending.reject(failure);
    }
    pendingRequests.clear();
  };

  worker.addEventListener('message', messageListener as EventListener);
  worker.addEventListener('error', errorListener as EventListener);

  return {
    requestInference(request: InferenceRequestInput): Promise<InferenceResponseMessage> {
      const requestMessage = serializeInferenceMessage(createInferenceRequestMessage(request));

      return new Promise<InferenceResponseMessage>((resolve, reject) => {
        pendingRequests.set(request.requestId, { resolve: resolve as (value: InferenceResponseMessage | ModelStatusResponseMessage | ModelReadyMessage) => void, reject });
        worker.postMessage(requestMessage);
      });
    },
    getModelStatus(requestId: string, modelId: string): Promise<ModelStatusResponseMessage> {
      return new Promise<ModelStatusResponseMessage>((resolve, reject) => {
        pendingRequests.set(requestId, { resolve: resolve as (value: InferenceResponseMessage | ModelStatusResponseMessage | ModelReadyMessage) => void, reject });
        worker.postMessage(createModelStatusRequestMessage(requestId, modelId));
      });
    },
    prepareModel(requestId: string, modelId: string): Promise<ModelReadyMessage> {
      return new Promise<ModelReadyMessage>((resolve, reject) => {
        pendingRequests.set(requestId, { resolve: resolve as (value: InferenceResponseMessage | ModelStatusResponseMessage | ModelReadyMessage) => void, reject });
        worker.postMessage(createModelPrepareRequestMessage(requestId, modelId));
      });
    },
    unloadModel(requestId: string, modelId: string): Promise<ModelReadyMessage> {
      return new Promise<ModelReadyMessage>((resolve, reject) => {
        pendingRequests.set(requestId, { resolve: resolve as (value: InferenceResponseMessage | ModelStatusResponseMessage | ModelReadyMessage) => void, reject });
        worker.postMessage(createModelUnloadMessage(requestId, modelId));
      });
    },
    cancelInference(requestId: string, reason?: string): void {
      const cancelMessage: InferenceCancelMessage = {
        type: INFERENCE_MESSAGE_TYPES.CANCEL,
        requestId,
        reason,
      };

      if (isInferenceCancelMessage(cancelMessage)) {
        worker.postMessage(cancelMessage);
      }
    },
    dispose(): void {
      worker.removeEventListener('message', messageListener as EventListener);
      worker.removeEventListener('error', errorListener as EventListener);
      worker.terminate?.();
      pendingRequests.clear();
    },
    getWorker(): WorkerLike {
      return worker;
    },
  };
}

export function bootstrapOffscreenDocument(options: OffscreenInferenceHostOptions = {}): OffscreenInferenceHost {
  const host = createOffscreenInferenceHost(options);

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!isObject(message) || typeof message.type !== 'string') {
        return false;
      }

      if (message.type === INFERENCE_MESSAGE_TYPES.REQUEST && isInferenceRequestMessage(message)) {
        host
          .requestInference(message)
          .then((response) => {
            sendResponse(response);
          })
          .catch((error) => {
            sendResponse({
              type: INFERENCE_MESSAGE_TYPES.ERROR,
              requestId: message.requestId,
              error: error instanceof AegisError
                ? error.toJSON()
                : {
                    code: 'WORKER_FAILURE',
                    message: error instanceof Error ? error.message : String(error),
                  },
            } satisfies InferenceErrorMessage);
          });

        return true;
      }

      if (message.type === INFERENCE_MESSAGE_TYPES.CANCEL && isString(message.requestId)) {
        host.cancelInference(message.requestId, isString(message.reason) ? message.reason : undefined);
        sendResponse({ ok: true });
        return false;
      }

      return false;
    });
  }

  return host;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  bootstrapOffscreenDocument();
}
