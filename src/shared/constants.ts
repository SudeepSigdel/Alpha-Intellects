export const PERSON1_MODEL_ID = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC';

export const DEFAULT_INFERENCE_CONTEXT_WINDOW = 4096;
export const DEFAULT_INFERENCE_MAX_TOKENS = 128;

export const INFERENCE_MESSAGE_TYPES = {
  REQUEST: 'inference/request',
  PROGRESS: 'inference/progress',
  RESPONSE: 'inference/response',
  ERROR: 'inference/error',
  CANCEL: 'inference/cancel',
} as const;
