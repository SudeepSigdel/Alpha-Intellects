import { afterEach, expect, test, vi } from 'vitest';

import { createAegisModelRecord, createAegisWebLLMConfig } from '../../src/model/webllm-app-config';
import { PERSON1_MODEL_ID } from '../../src/shared/constants';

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
    'chrome-extension://extension-id/models/Qwen2-0.5B-Instruct-q4f16_1-webgpu.wasm',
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
