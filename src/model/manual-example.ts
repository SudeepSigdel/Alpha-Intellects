import type { LocalModelConfig, ModelRequest, ModelResponse } from './types';
import { LocalTransformersModel } from './LocalTransformersModel';

export const runLocalModelExample = async (
  config: LocalModelConfig,
  request: ModelRequest = { task: 'Return the number 4.' },
): Promise<ModelResponse> => {
  const model = new LocalTransformersModel(config);
  await model.initialize();

  try {
    return await model.generate(request);
  } finally {
    await model.dispose();
  }
};
