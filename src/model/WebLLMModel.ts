import { ModelError } from './errors';
import { validateModelRequest } from './Model';
import type { Model, ModelRequest, ModelResponse, LocalModelConfig } from './types';
import { createOffscreenInferenceHost, type OffscreenInferenceHost } from '../offscreen/offscreen';
import type { DOMSnapshot } from '../contracts/dom-schema';

type HostFactory = () => OffscreenInferenceHost;

export interface WebLLMModelOptions {
  hostFactory?: HostFactory;
}

export class WebLLMModel implements Model {
  private host: OffscreenInferenceHost | null = null;
  private initialized = false;

  constructor(private readonly config: LocalModelConfig = {}, private readonly options: WebLLMModelOptions = {}) {}

  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      this.host = this.options.hostFactory?.() ?? createOffscreenInferenceHost();
      this.initialized = true;
    } catch (error) {
      throw new ModelError('MODEL_INITIALIZATION_FAILED', error instanceof Error ? error.message : String(error));
    }
  }

  async generate(request: ModelRequest): Promise<ModelResponse> {
    validateModelRequest(request);
    if (!this.initialized || this.host === null) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The WebLLM model must be initialized before generation');
    }

    const requestId = `webllm-${Date.now()}-${Math.floor(Math.random() * 100000)}`;

    // Construct a minimal DOM snapshot so the existing offscreen worker can run.
    const snapshot: DOMSnapshot = {
      snapshotId: requestId,
      url: '',
      title: '',
      elements: [],
    };

    const taskContext = typeof request.context === 'string' && request.context.trim().length > 0
      ? { description: request.context }
      : undefined;

    try {
      const response = await this.host.requestInference({
        requestId,
        goal: request.task,
        snapshot,
        taskContext,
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
