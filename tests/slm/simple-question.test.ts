import { expect, test, vi } from 'vitest';

import { LocalTransformersModel } from '../../src/model';

test('SLM answers a simple question through the local model adapter', async () => {
  const question = 'What is 2 + 2? Answer with only the number.';
  const expectedPrompt = `Task: ${question}`;
  const runtime = vi.fn(async (prompt: string) => [
    { generated_text: `${prompt} 4` },
  ]);
  const loadRuntime = vi.fn(async () => runtime);
  const model = new LocalTransformersModel(
    {
      modelId: 'unit-test-slm',
      temperature: 0,
      maxTokens: 8,
    },
    loadRuntime,
  );

  await model.initialize();

  try {
    const response = await model.generate({ task: question });

    expect(loadRuntime).toHaveBeenCalledOnce();
    expect(runtime).toHaveBeenCalledWith(
      expectedPrompt,
      expect.objectContaining({
        max_new_tokens: 8,
        temperature: 0,
      }),
    );
    expect(response.text).toBe('4');
  } finally {
    await model.dispose();
  }
});
