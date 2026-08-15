import { ModelError } from './errors';
import { validateModelRequest } from './Model';
import type { LocalModelConfig, Model, ModelRequest, ModelResponse, ModelUsage } from './types';

type TransformersPipeline = (input: string, options?: Record<string, unknown>) => Promise<unknown>;

type TransformersLoader = (config: LocalModelConfig) => Promise<TransformersPipeline>;

export function resolveTransformersModelSource(config: LocalModelConfig): string {
  const source = config.modelPath ?? config.modelId?.trim();
  if (!source) {
    throw new ModelError('MODEL_NOT_CONFIGURED', 'A modelId or modelPath must be configured before initialization');
  }

  if (config.modelPath) {
    return source;
  }

  if (source === 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' || source === 'mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC') {
    return 'onnx-community/Qwen2.5-0.5B-Instruct';
  }

  if (source.includes('/')) {
    return source;
  }

  throw new ModelError(
    'MODEL_NOT_CONFIGURED',
    `Model id "${source}" is not a Transformers-compatible repository. Use a full Hugging Face repo id like "onnx-community/Qwen2.5-0.5B-Instruct" or provide modelPath to a local transformers model.`,
  );
}

const buildPrompt = (request: ModelRequest): string => {
  if (request.prompt) {
    return request.prompt;
  }

  const context = request.context?.trim();

  if (!context) {
    return `Task: ${request.task.trim()}`;
  }

  return [`Task: ${request.task.trim()}`, `Context: ${context}`].join('\n');
};

const extractText = (result: unknown, prompt: string): string => {
  if (typeof result === 'string') {
    return result.trim();
  }

  if (Array.isArray(result) && result.length > 0) {
    const first = result[0];
    if (typeof first === 'string') {
      return first.trim();
    }

    if (first && typeof first === 'object') {
      const record = first as Record<string, unknown>;
      if (typeof record.generated_text === 'string') {
        return normalizeGeneratedText(record.generated_text, prompt);
      }

      if (typeof record.text === 'string') {
        return normalizeGeneratedText(record.text, prompt);
      }
    }
  }

  if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>;
    if (typeof record.generated_text === 'string') {
      return normalizeGeneratedText(record.generated_text, prompt);
    }

    if (typeof record.text === 'string') {
      return normalizeGeneratedText(record.text, prompt);
    }
  }

  throw new ModelError('MODEL_INFERENCE_FAILED', 'The local runtime returned an unexpected response shape');
};

const normalizeGeneratedText = (text: string, prompt: string): string => {
  const trimmed = text.trim();
  if (trimmed.startsWith(prompt)) {
    return trimmed.slice(prompt.length).trimStart();
  }

  return trimmed;
};

const extractUsage = (result: unknown): ModelUsage | undefined => {
  const candidate = Array.isArray(result) ? result[0] : result;
  if (!candidate || typeof candidate !== 'object') {
    return undefined;
  }

  const record = candidate as Record<string, unknown>;
  const usage: ModelUsage = {};

  if (typeof record.input_tokens === 'number') {
    usage.inputTokens = record.input_tokens;
  }

  if (typeof record.output_tokens === 'number') {
    usage.outputTokens = record.output_tokens;
  }

  return Object.keys(usage).length > 0 ? usage : undefined;
};

const defaultLoader: TransformersLoader = async (config) => {
  const source = resolveTransformersModelSource(config);

  const { pipeline } = await import('@huggingface/transformers');
  const pipelineOptions: Record<string, unknown> = {};

  if (config.device !== undefined) {
    pipelineOptions.device = config.device;
  }

  return (await pipeline('text-generation', source, pipelineOptions)) as TransformersPipeline;
};

export class LocalTransformersModel implements Model {
  private pipeline: TransformersPipeline | null = null;
  private initialized = false;

  constructor(
    private readonly config: LocalModelConfig,
    private readonly loader: TransformersLoader = defaultLoader,
  ) {}

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    try {
      this.pipeline = await this.loader(this.config);
      this.initialized = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown initialization failure';
      const code = this.config.modelPath !== undefined && /enoent|not found|404/i.test(message)
        ? 'MODEL_FILE_MISSING'
        : error instanceof ModelError
          ? error.code
          : 'MODEL_INITIALIZATION_FAILED';

      throw new ModelError(code, `Failed to initialize the local transformers runtime: ${message}`, {
        cause: error instanceof Error ? error : undefined,
      });
    }
  }

  async generate(request: ModelRequest): Promise<ModelResponse> {
    validateModelRequest(request);
    this.ensureInitialized();

    const prompt = buildPrompt(request);
    const generationOptions: Record<string, unknown> = {};

    if (this.config.temperature !== undefined) {
      generationOptions.temperature = this.config.temperature;
    }

    if (this.config.maxTokens !== undefined) {
      generationOptions.max_new_tokens = this.config.maxTokens;
    }

    const startedAt = performance.now();

    try {
      const output = await this.pipeline!(prompt, generationOptions);
      const latencyMs = Math.round(performance.now() - startedAt);

      return {
        text: extractText(output, prompt),
        usage: extractUsage(output),
        latencyMs,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown inference failure';
      throw new ModelError('MODEL_INFERENCE_FAILED', `Local inference failed: ${message}`, {
        cause: error instanceof Error ? error : undefined,
      });
    }
  }

  async dispose(): Promise<void> {
    this.pipeline = null;
    this.initialized = false;
  }

  private ensureInitialized(): void {
    if (!this.initialized || this.pipeline === null) {
      throw new ModelError('MODEL_NOT_INITIALIZED', 'The local model must be initialized before generation');
    }
  }
}

export type { TransformersLoader };
