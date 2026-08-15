export const PERSON1_MODEL_ID = 'Qwen3-4B-q4f16_1-MLC';

export const WEBLLM_MODEL_IDS = [
  'Qwen3-0.6B-q4f16_1-MLC',
  'Qwen3-1.7B-q4f16_1-MLC',
  'Phi-4-mini-instruct-q4f16_1-MLC',
  PERSON1_MODEL_ID,
] as const;

export const DEFAULT_INFERENCE_CONTEXT_WINDOW = 4096;
export const DEFAULT_INFERENCE_MAX_TOKENS = 128;

export const INFERENCE_MESSAGE_TYPES = {
  REQUEST: 'inference/request',
  PROGRESS: 'inference/progress',
  RESPONSE: 'inference/response',
  ERROR: 'inference/error',
  CANCEL: 'inference/cancel',
  MODEL_STATUS_REQUEST: 'model/status-request',
  MODEL_STATUS_RESPONSE: 'model/status-response',
  MODEL_PREPARE_REQUEST: 'model/prepare-request',
  MODEL_READY: 'model/ready',
  MODEL_UNLOAD: 'model/unload',
} as const;
