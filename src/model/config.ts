import type { LocalModelConfig } from './types';

const readEnvString = (env: Record<string, string | undefined>, key: string): string | undefined => {
  const value = env[key]?.trim();
  return value && value.length > 0 ? value : undefined;
};

const readEnvNumber = (env: Record<string, string | undefined>, key: string): number | undefined => {
  const value = readEnvString(env, key);
  if (value === undefined) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

export const readLocalModelConfigFromEnv = (env: Record<string, string | undefined>): LocalModelConfig => ({
  modelId: readEnvString(env, 'AEGISWEB_MODEL_ID'),
  modelPath: readEnvString(env, 'AEGISWEB_MODEL_PATH'),
  device: readEnvString(env, 'AEGISWEB_MODEL_DEVICE'),
  temperature: readEnvNumber(env, 'AEGISWEB_MODEL_TEMPERATURE'),
  maxTokens: readEnvNumber(env, 'AEGISWEB_MODEL_MAX_TOKENS'),
});
