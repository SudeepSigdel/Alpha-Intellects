import { afterEach, expect, test, vi } from 'vitest';

import { createModelRecord, createAegisModelRecord, createAegisWebLLMConfig, createWebLLMConfig } from '../../src/model/webllm-app-config';
import { WEBLLM_MODEL_IDS, PERSON1_MODEL_ID } from '../../src/shared/constants';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('resolves the bundled model WASM relative to the generated worker at runtime', () => {
  vi.stubGlobal('location', {
    href: 'chrome-extension://extension-id/assets/inference.worker.js',
  });

  const record = createAegisModelRecord();

  expect(record.model_id).toBe(PERSON1_MODEL_ID);
  expect(record.model_lib).toBe(
    'chrome-extension://extension-id/models/Qwen3-4B-q4f16_1-ctx4k_cs1k-webgpu.wasm',
  );
  expect(record.model_lib).not.toContain('undefined');
});

test('uses IndexedDB for persistent model-weight caching', () => {
  vi.stubGlobal('location', {
    href: 'chrome-extension://extension-id/assets/inference.worker.js',
  });

  const config = createAegisWebLLMConfig();

  expect(config.cacheBackend).toBe('indexeddb');
  expect(config.model_list).toHaveLength(1);
});

test('builds a per-model record for every supported model id', () => {
  vi.stubGlobal('location', {
    href: 'chrome-extension://extension-id/assets/inference.worker.js',
  });

  for (const modelId of WEBLLM_MODEL_IDS) {
    const record = createModelRecord(modelId);
    expect(record.model_id).toBe(modelId);
    expect(record.model_lib).toMatch(/^chrome-extension:\/\/extension-id\/models\/[^/]+\.wasm$/);
    expect(record.model_lib).not.toContain('undefined');
    expect(record.model).toMatch(/^https:\/\/huggingface\.co\/mlc-ai\//);
    expect(record.vram_required_MB).toBeGreaterThan(0);
  }
});

test('createWebLLMConfig targets a single named model', () => {
  vi.stubGlobal('location', {
    href: 'chrome-extension://extension-id/assets/inference.worker.js',
  });

  const config = createWebLLMConfig('Qwen3-0.6B-q4f16_1-MLC');

  expect(config.cacheBackend).toBe('indexeddb');
  expect(config.model_list).toHaveLength(1);
  expect(config.model_list[0]?.model_id).toBe('Qwen3-0.6B-q4f16_1-MLC');
  expect(config.model_list[0]?.model_lib).toContain('Qwen3-0.6B-q4f16_1_cs1k-webgpu.wasm');
});
