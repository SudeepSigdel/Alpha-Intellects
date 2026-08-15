import type { AppConfig, ModelRecord } from '@mlc-ai/web-llm';

import { PERSON1_MODEL_ID } from '../shared/constants';

export const AEGIS_MODEL_VERSION = 'qwen2.5-0.5b-q4f16_1-webllm-0.2.84-v1';
export const AEGIS_MODEL_VRAM_MB = 944.62;
export const AEGIS_MODEL_RUNTIME_FILE = 'Qwen2-0.5B-Instruct-q4f16_1-webgpu.wasm';

function getBundledModelRuntimeUrl(): string {
  const runtimeBaseUrl = typeof globalThis.location?.href === 'string'
    ? globalThis.location.href
    : import.meta.url;
  return new URL(`../models/${AEGIS_MODEL_RUNTIME_FILE}`, runtimeBaseUrl).href;
}

export function createAegisModelRecord(): ModelRecord {
  return {
    model: 'https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
    model_id: PERSON1_MODEL_ID,
    // The executable WASM is reviewed and shipped inside the extension. Only
    // model weight data is downloaded on first setup.
    model_lib: getBundledModelRuntimeUrl(),
    low_resource_required: true,
    vram_required_MB: AEGIS_MODEL_VRAM_MB,
    overrides: {
      context_window_size: 4096,
    },
  };
}

export function createAegisWebLLMConfig(): AppConfig {
  return {
    model_list: [createAegisModelRecord()],
    cacheBackend: 'indexeddb',
  };
}
