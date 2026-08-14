import { ModelError } from './errors';
import { validateModelRequest } from './Model';
import type { Model, ModelRequest, ModelResponse, LocalModelConfig } from './types';
import type { InferenceProgressMessage } from '../contracts/message-schema';
import { createOffscreenInferenceHost, type OffscreenInferenceHost } from '../offscreen/offscreen';

type HostFactory = () => OffscreenInferenceHost;

export interface WebLLMModelOptions {
  hostFactory?: HostFactory;
  onProgress?: (message: InferenceProgressMessage) => void;
}

export class WebLLMModel implements Model {
  private host: OffscreenInferenceHost | null = null;
  private initialized = false;

  constructor(private readonly config: LocalModelConfig = {}, private readonly options: WebLLMModelOptions = {}) {}

  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      this.host = this.options.hostFactory?.() ?? createOffscreenInferenceHost({ onProgress: this.options.onProgress });
      this.initialized = true;
    } catch (error) {
      throw new ModelError('MODEL_INITIALIZATION_FAILED', error instanceof Error ? error.message : String(error));
    }
  }

  async isModelCached(requestId = `model-status-${Date.now()}`): Promise<boolean> {
    if (!this.initialized || this.host === null) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The WebLLM model must be initialized before checking its cache');
    }
    if (!this.host.getModelStatus) {
      return false;
    }
    return (await this.host.getModelStatus(requestId)).cached;
  }

  async prepare(requestId = `model-prepare-${Date.now()}`): Promise<void> {
    if (!this.initialized || this.host === null) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The WebLLM model must be initialized before preparation');
    }
    if (!this.host.prepareModel) {
      throw new ModelError('MODEL_INITIALIZATION_FAILED', 'The inference host does not support model preparation');
    }
    await this.host.prepareModel(requestId);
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
      const response = await this.host.requestInference({
        requestId,
        goal: request.task,
        snapshot: request.snapshot,
        taskContext,
        prompt: request.prompt,
      });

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
      const message = error instanceof Error ? error.message : String(error);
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
