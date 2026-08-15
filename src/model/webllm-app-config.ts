import type { AppConfig, ModelRecord } from '@mlc-ai/web-llm';

import { PERSON1_MODEL_ID } from '../shared/constants';

export const AEGIS_MODEL_VERSION = 'qwen3-4b-q4f16_1-webllm-0.2.84-v1';
export const AEGIS_MODEL_VRAM_MB = 4608;
export const AEGIS_MODEL_RUNTIME_FILE = 'Qwen3-4B-q4f16_1-ctx4k_cs1k-webgpu.wasm';

function getBundledModelRuntimeUrl(): string {
  const runtimeBaseUrl = typeof globalThis.location?.href === 'string'
    ? globalThis.location.href
    : import.meta.url;
  return new URL(`../models/${AEGIS_MODEL_RUNTIME_FILE}`, runtimeBaseUrl).href;
}

export function createAegisModelRecord(): ModelRecord {
  return {
    model: 'https://huggingface.co/mlc-ai/Qwen3-4B-q4f16_1-MLC',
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
