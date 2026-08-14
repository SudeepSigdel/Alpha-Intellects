import { ModelError } from './errors';
import { validateModelRequest } from './Model';
import type { Model, ModelRequest, ModelResponse } from './types';

export interface MockModelOptions {
  responsePrefix?: string;
}

export class MockModel implements Model {
  private initialized = false;
  private generationCount = 0;
  private readonly responsePrefix: string;

  constructor(options: MockModelOptions = {}) {
    this.responsePrefix = options.responsePrefix ?? 'Mock response';
  }

  async initialize(): Promise<void> {
    this.initialized = true;
  }

  async generate(request: ModelRequest): Promise<ModelResponse> {
    validateModelRequest(request);
    this.ensureInitialized();

    this.generationCount += 1;

    return {
      text: `${this.responsePrefix} ${this.generationCount}: ${request.task.trim()}`,
    };
  }

  async dispose(): Promise<void> {
    this.initialized = false;
  }

  get generationCalls(): number {
    return this.generationCount;
  }

  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The mock model must be initialized before generation');
    }
  }
}
