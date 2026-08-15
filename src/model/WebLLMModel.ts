import { ModelError } from './errors';
import { validateModelRequest } from './Model';
import type { Model, ModelRequest, ModelResponse, LocalModelConfig } from './types';
import { PERSON1_MODEL_ID } from '../shared/constants';
import type { InferenceProgressMessage, InferenceRequestInput } from '../contracts/message-schema';
import { validatePromptTaskIntent, type PromptTaskIntent } from '../contracts/task-intent-schema';
import { validateBrowserTaskPlan, validateGeneratedFieldContent, type BrowserTaskPlan, type GeneratedFieldContent } from '../contracts/browser-task-plan-schema';
import { createOffscreenInferenceHost, type OffscreenInferenceHost } from '../offscreen/offscreen';

type HostFactory = () => OffscreenInferenceHost;

export interface WebLLMModelOptions {
  hostFactory?: HostFactory;
  onProgress?: (message: InferenceProgressMessage) => void;
  inferenceTimeoutMs?: number;
}

export class WebLLMModel implements Model {
  private host: OffscreenInferenceHost | null = null;
  private initialized = false;

  constructor(private readonly config: LocalModelConfig = {}, private readonly options: WebLLMModelOptions = {}) {}

  private createHost(): OffscreenInferenceHost {
    return this.options.hostFactory?.()
      ?? createOffscreenInferenceHost({ onProgress: this.options.onProgress });
  }

  private async requestInference(request: InferenceRequestInput) {
    if (!this.host) throw new ModelError('MODEL_NOT_INITIALIZED', 'The inference host is unavailable');
    const timeoutMs = this.options.inferenceTimeoutMs ?? 90_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.host.requestInference(request),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            this.host?.cancelInference(request.requestId, 'Inference timed out.');
            reject(new ModelError(
              'MODEL_INFERENCE_FAILED',
              `Local inference timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
            ));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private describeInferenceError(error: unknown): string {
    if (error && typeof error === 'object') {
      const candidate = error as { message?: unknown; details?: unknown; code?: unknown };
      const message = typeof candidate.message === 'string' ? candidate.message : String(error);
      const details = typeof candidate.details === 'string' && candidate.details.trim() ? candidate.details.trim() : '';
      const code = typeof candidate.code === 'string' ? candidate.code : '';
      return [code, message, details].filter((part, index, parts) => part && parts.indexOf(part) === index).join(': ');
    }
    return String(error);
  }

  private shouldRetryWithFreshWorker(error: unknown): boolean {
    if (!(error instanceof ModelError)) return false;
    return /Expected (?:task_intent|task_plan|generated_content) but received (?:action|a legacy action response)|legacy action response|does not match the requested structured-output contract/i.test(error.message);
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      this.host = this.createHost();
      this.initialized = true;
    } catch (error) {
      throw new ModelError('MODEL_INITIALIZATION_FAILED', error instanceof Error ? error.message : String(error));
    }
  }

  async isModelCached(requestId = `model-status-${Date.now()}`, modelId?: string): Promise<boolean> {
    if (!this.initialized || this.host === null) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The WebLLM model must be initialized before checking its cache');
    }
    if (!this.host.getModelStatus) {
      return false;
    }
    return (await this.host.getModelStatus(requestId, modelId ?? PERSON1_MODEL_ID)).cached;
  }

  async prepare(requestId = `model-prepare-${Date.now()}`, modelId?: string): Promise<void> {
    if (!this.initialized || this.host === null) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The WebLLM model must be initialized before preparation');
    }
    if (!this.host.prepareModel) {
      throw new ModelError('MODEL_INITIALIZATION_FAILED', 'The inference host does not support model preparation');
    }
    const targetModelId = modelId ?? PERSON1_MODEL_ID;
    try {
      await this.host.prepareModel(requestId, targetModelId);
    } catch (firstError) {
      // Extension reloads and a WebGPU device loss can leave a stale worker
      // behind. Retry exactly once with a newly-created worker before asking
      // the user to intervene or clear the downloaded model cache.
      this.host.dispose();
      this.host = this.createHost();
      if (!this.host.prepareModel) {
        throw new ModelError('MODEL_INITIALIZATION_FAILED', 'The fresh inference host does not support model preparation', {
          cause: firstError instanceof Error ? firstError : undefined,
        });
      }
      try {
        await this.host.prepareModel(`${requestId}-fresh-worker-retry`, targetModelId);
      } catch (retryError) {
        const firstMessage = this.describeInferenceError(firstError);
        const retryMessage = this.describeInferenceError(retryError);
        throw new ModelError(
          'MODEL_INITIALIZATION_FAILED',
          `Local model preparation failed after a fresh-worker retry: ${retryMessage}`,
          { cause: new Error(firstMessage, { cause: retryError }) },
        );
      }
    }
  }

  async unloadModel(requestId: string, modelId: string): Promise<void> {
    if (!this.initialized || this.host === null || !this.host.unloadModel) return;
    await this.host.unloadModel(requestId, modelId);
  }

  private async runStructuredInference<T>(
    request: InferenceRequestInput,
    responseKind: 'task_intent' | 'task_plan' | 'generated_content',
    read: (response: Awaited<ReturnType<WebLLMModel['requestInference']>>) => T | undefined,
    validate: (value: T) => T,
  ): Promise<T> {
    if (!this.initialized || this.host === null) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The WebLLM model must be initialized before structured inference');
    }
    const run = async (requestId: string): Promise<T> => {
      const response = await this.requestInference({ ...request, requestId, responseKind });
      const value = response.responseKind === responseKind ? read(response) : undefined;
      if (!value) throw new ModelError('MODEL_INFERENCE_FAILED', `Expected ${responseKind} but received ${response.responseKind ?? 'a legacy action response'}.`);
      return validate(value);
    };
    try {
      return await run(request.requestId);
    } catch (firstError) {
      if (this.host && this.shouldRetryWithFreshWorker(firstError)) {
        this.host.dispose();
        this.host = this.createHost();
        try {
          return await run(`${request.requestId}-protocol-retry`);
        } catch (retryError) {
          throw new ModelError(
            'MODEL_INFERENCE_FAILED',
            `Structured ${responseKind} inference failed after a fresh-worker retry: ${this.describeInferenceError(retryError)}`,
            { cause: firstError instanceof Error ? firstError : undefined },
          );
        }
      }
      throw firstError;
    }
  }

  async generateTaskPlan(request: InferenceRequestInput): Promise<BrowserTaskPlan> {
    return this.runStructuredInference(request, 'task_plan', (response) => response.taskPlan, validateBrowserTaskPlan);
  }

  async generateFieldContent(request: InferenceRequestInput): Promise<GeneratedFieldContent> {
    return this.runStructuredInference(request, 'generated_content', (response) => response.generatedContent, validateGeneratedFieldContent);
  }


  async generateTaskIntent(request: InferenceRequestInput): Promise<PromptTaskIntent> {
    if (!this.initialized || this.host === null) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The WebLLM model must be initialized before task analysis');
    }

    const run = async (requestId: string): Promise<PromptTaskIntent> => {
      const response = await this.requestInference({
        ...request,
        requestId,
        responseKind: 'task_intent',
      });
      if (response.responseKind !== 'task_intent' || !response.taskIntent) {
        throw new ModelError(
          'MODEL_INFERENCE_FAILED',
          `Expected task_intent but received ${response.responseKind ?? 'a legacy action response'}.`,
        );
      }
      return validatePromptTaskIntent(response.taskIntent);
    };

    try {
      return await run(request.requestId);
    } catch (firstError) {
      // An extension reload can leave an older module worker alive briefly. A
      // one-time fresh-worker retry upgrades the protocol without asking the
      // user to re-enter the task or silently falling back to an action schema.
      if (this.host && this.shouldRetryWithFreshWorker(firstError)) {
        this.host.dispose();
        this.host = this.createHost();
        try {
          return await run(`${request.requestId}-protocol-retry`);
        } catch (retryError) {
          const firstMessage = this.describeInferenceError(firstError);
          const retryMessage = this.describeInferenceError(retryError);
          throw new ModelError(
            'MODEL_INFERENCE_FAILED',
            `Structured task-context inference failed after a fresh-worker retry: ${retryMessage}`,
            { cause: new Error(firstMessage, { cause: retryError }) },
          );
        }
      }

      if (firstError instanceof ModelError) throw firstError;
      const message = this.describeInferenceError(firstError);
      throw new ModelError('MODEL_INFERENCE_FAILED', `Task-context inference error: ${message}`, {
        cause: firstError instanceof Error ? firstError : undefined,
      });
    }
  }

  async generate(request: ModelRequest): Promise<ModelResponse> {
    validateModelRequest(request);
    if (!this.initialized || this.host === null) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The WebLLM model must be initialized before generation');
    }

    if (!request.snapshot) {
      throw new ModelError('INVALID_REQUEST', 'WebLLM generation requires a DOM snapshot in the model request');
    }

    const requestId = request.requestId ?? `webllm-${Date.now()}-${Math.floor(Math.random() * 100000)}`;

    const taskContext = request.taskContext ?? (
      typeof request.context === 'string' && request.context.trim().length > 0
        ? { description: request.context }
        : undefined
    );

    try {
      const response = await this.requestInference({
        requestId,
        goal: request.task,
        snapshot: request.snapshot,
        taskContext,
        prompt: request.prompt,
      });

      if (!response.modelAction) {
        throw new ModelError('MODEL_INFERENCE_FAILED', 'The local model did not return an action proposal');
      }

      // Map inference metrics to ModelResponse usage + latency
      const usage = response.metrics ? {
        inputTokens: response.metrics.promptTokens,
        outputTokens: response.metrics.completionTokens,
      } : undefined;

      const latencyMs = response.metrics?.inferenceMs;

      // Return the structured model action as text to preserve the generic Model contract.
      const text = JSON.stringify(response.modelAction);

      return {
        text,
        usage,
        latencyMs,
      };
    } catch (error) {
      // Map worker errors to ModelError codes conservatively
      const message = this.describeInferenceError(error);
      if (message.includes('cancel') || message.includes('Cancelled')) {
        throw new ModelError('MODEL_INFERENCE_FAILED', `Inference cancelled: ${message}`);
      }
      throw new ModelError('MODEL_INFERENCE_FAILED', `Inference error: ${message}`);
    }
  }

  async dispose(): Promise<void> {
    if (this.host) {
      try {
        this.host.dispose();
      } catch (error) {
        throw new ModelError('MODEL_INFERENCE_FAILED', error instanceof Error ? error.message : String(error));
      } finally {
        this.host = null;
        this.initialized = false;
      }
    }
  }
}

export default WebLLMModel;
