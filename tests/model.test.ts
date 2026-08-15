import { expect, test, vi } from 'vitest';

import { LocalTransformersModel, ModelError, MockModel, validateModelRequest } from '../src/model';
import { resolveTransformersModelSource } from '../src/model/LocalTransformersModel';
import type { DOMSnapshot } from '../src/contracts/dom-schema';

const requestSnapshot: DOMSnapshot = {
  snapshotId: 's1',
  url: 'https://example.test/',
  title: 'Example',
  elements: [
    { id: 'e1', tag: 'input', label: 'Email', type: 'email', name: 'email' },
  ],
};

test('model interface accepts a request', () => {
  expect(() => validateModelRequest({ task: 'Return the number 4.' })).not.toThrow();
});

test('mock model returns a deterministic response', async () => {
  const model = new MockModel();

  await model.initialize();
  const response = await model.generate({
    task: 'Return the number 4.',
  });

  expect(response).toEqual({
    text: 'Mock response 1: Return the number 4.',
  });
});

test('mock model supports multiple generations', async () => {
  const model = new MockModel();

  await model.initialize();

  const first = await model.generate({ task: 'Alpha' });
  const second = await model.generate({ task: 'Beta' });

  expect(first.text).toBe('Mock response 1: Alpha');
  expect(second.text).toBe('Mock response 2: Beta');
});

test('invalid requests are rejected', async () => {
  const model = new MockModel();

  expect(() => validateModelRequest({ task: '' })).toThrow(ModelError);
  expect(() => validateModelRequest({ task: 'Valid', context: 123 as unknown as string })).toThrow(ModelError);
  await model.initialize();

  await expect(model.generate({ task: '' })).rejects.toMatchObject({
    code: 'INVALID_REQUEST',
  });
});

test('mock lifecycle resets initialization state', async () => {
  const model = new MockModel();

  await model.initialize();
  await model.dispose();

  await expect(model.generate({ task: 'Try again' })).rejects.toMatchObject({
    code: 'MODEL_NOT_INITIALIZED',
  });
});

test('runtime initialization errors are surfaced', async () => {
  const model = new LocalTransformersModel(
    {},
    async () => {
      throw new Error('boom');
    },
  );

  await expect(model.initialize()).rejects.toMatchObject({
    code: 'MODEL_INITIALIZATION_FAILED',
  });
});

test('missing model configuration is rejected', async () => {
  const model = new LocalTransformersModel({});

  await expect(model.initialize()).rejects.toMatchObject({
    code: 'MODEL_NOT_CONFIGURED',
  });
});

test('missing model files are reported explicitly', async () => {
  const model = new LocalTransformersModel(
    {
      modelPath: './missing-model',
    },
    async () => {
      throw new Error('ENOENT: no such file or directory');
    },
  );

  await expect(model.initialize()).rejects.toMatchObject({
    code: 'MODEL_FILE_MISSING',
  });
});

test('local runtime rejects generation before initialization', async () => {
  const model = new LocalTransformersModel({});

  await expect(model.generate({ task: 'Hello' })).rejects.toMatchObject({
    code: 'MODEL_NOT_INITIALIZED',
  });
});

test('local transformers remains compatible when a request carries a snapshot', async () => {
  const model = new LocalTransformersModel(
    {},
    async () => async () => 'generated text',
  );

  await model.initialize();

  const response = await model.generate({
    task: 'Fill the email',
    context: 'PAGE context',
    snapshot: requestSnapshot,
  });

  expect(response.text).toBe('generated text');
  await model.dispose();
});

test('local transformers uses an explicit prompt when provided', async () => {
  const pipeline = vi.fn(async (input: string) => {
    expect(input).toBe('EXACT PROMPT');
    return 'generated text';
  });
  const model = new LocalTransformersModel(
    {},
    async () => pipeline,
  );

  await model.initialize();

  const response = await model.generate({
    task: 'Fallback task',
    context: 'Fallback context',
    prompt: 'EXACT PROMPT',
    snapshot: requestSnapshot,
  });

  expect(response.text).toBe('generated text');
  expect(pipeline).toHaveBeenCalledOnce();
  await model.dispose();
});

test('the bundled WebLLM model id maps to the Transformers base model for local shell inference', () => {
  expect(resolveTransformersModelSource({ modelId: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' })).toBe(
    'onnx-community/Qwen2.5-0.5B-Instruct',
  );
  expect(resolveTransformersModelSource({ modelId: 'mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC' })).toBe(
    'onnx-community/Qwen2.5-0.5B-Instruct',
  );
});

test('mock model remains compatible when a request carries a snapshot', async () => {
  const model = new MockModel();

  await model.initialize();
  const response = await model.generate({
    task: 'Return the number 4.',
    context: 'PAGE context',
    snapshot: requestSnapshot,
  });

  expect(response).toEqual({
    text: 'Mock response 1: Return the number 4.',
  });
});
