import { expect, test } from 'vitest';

import { LocalTransformersModel, readLocalModelConfigFromEnv, runLocalModelExample } from '../src/model';

const env = process.env;
const config = readLocalModelConfigFromEnv(env);
const hasConfig = Boolean(config.modelId || config.modelPath);
const runIntegration = env.AEGISWEB_RUN_LOCAL_MODEL_INTEGRATION === '1' && hasConfig;

test.runIf(runIntegration)('local model initializes, generates, and disposes', async () => {
  const model = new LocalTransformersModel(config);

  await model.initialize();
  try {
    const response = await model.generate({ task: 'Return the number 4.' });

    expect(response.text.trim()).not.toHaveLength(0);
  } finally {
    await model.dispose();
  }
});

test.runIf(runIntegration)('manual example helper works end to end', async () => {
  const response = await runLocalModelExample(config, { task: 'Return the number 4.' });

  expect(response.text.trim()).not.toHaveLength(0);
});
