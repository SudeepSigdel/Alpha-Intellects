import type { AppConfig, ModelRecord } from '@mlc-ai/web-llm';

import { PERSON1_MODEL_ID } from '../shared/constants';
import { getLocalModelInfo } from './model-catalog';

export const AEGIS_MODEL_VERSION = 'qwen3-4b-q4f16_1-webllm-0.2.84-v1';
export const AEGIS_MODEL_VRAM_MB = 4608;
export const AEGIS_MODEL_RUNTIME_FILE = 'Qwen3-4B-q4f16_1-ctx4k_cs1k-webgpu.wasm';

function getBundledModelRuntimeUrl(runtimeFile: string): string {
  const runtimeBaseUrl = typeof globalThis.location?.href === 'string'
    ? globalThis.location.href
    : import.meta.url;
  return new URL(`../models/${runtimeFile}`, runtimeBaseUrl).href;
}

export function createModelRecord(modelId: string): ModelRecord {
  const info = getLocalModelInfo(modelId);
  return {
    model: info.modelUrl,
    model_id: info.modelId,
    // The executable WASM is reviewed and shipped inside the extension. Only
    // model weight data is downloaded on first setup.
    model_lib: getBundledModelRuntimeUrl(info.runtimeFile),
    low_resource_required: info.lowResource,
    vram_required_MB: info.vramRequiredMb,
    overrides: {
      context_window_size: info.contextWindow,
    },
  };
}

export function createWebLLMConfig(modelId: string): AppConfig {
  return {
    model_list: [createModelRecord(modelId)],
    cacheBackend: 'indexeddb',
  };
}

export function createAegisModelRecord(): ModelRecord {
  return createModelRecord(PERSON1_MODEL_ID);
}

export function createAegisWebLLMConfig(): AppConfig {
  return createWebLLMConfig(PERSON1_MODEL_ID);
}
