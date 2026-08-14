import type { DOMSnapshot } from '../contracts/dom-schema';

export interface ModelRequest {
  task: string;
  context?: string;
  snapshot?: DOMSnapshot;
}

export interface ModelUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface ModelResponse {
  text: string;
  usage?: ModelUsage;
  latencyMs?: number;
}

export interface Model {
  initialize(): Promise<void>;
  generate(request: ModelRequest): Promise<ModelResponse>;
  dispose(): Promise<void>;
}

export interface LocalModelConfig {
  modelId?: string;
  modelPath?: string;
  device?: string;
  temperature?: number;
  maxTokens?: number;
}
