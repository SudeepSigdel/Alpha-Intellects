export type ModelErrorCode =
  | 'INVALID_REQUEST'
  | 'MODEL_NOT_INITIALIZED'
  | 'MODEL_NOT_CONFIGURED'
  | 'MODEL_FILE_MISSING'
  | 'MODEL_INITIALIZATION_FAILED'
  | 'MODEL_INFERENCE_FAILED';

export class ModelError extends Error {
  constructor(
    public readonly code: ModelErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ModelError';
  }
}

export const isModelError = (error: unknown): error is ModelError =>
  error instanceof ModelError;
