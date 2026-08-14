export interface SerializableErrorShape {
  code: string;
  message: string;
  details?: string;
}

export class AegisError extends Error {
  public readonly code: string;
  public readonly details?: string;

  constructor(code: string, message: string, details?: string) {
    super(message);
    this.name = 'AegisError';
    this.code = code;
    this.details = details;
  }

  toJSON(): SerializableErrorShape {
    return {
      code: this.code,
      message: this.message,
      details: this.details,
    };
  }
}

export class WebGPUUnavailableError extends AegisError {
  constructor(details?: string) {
    super('WEBGPU_UNAVAILABLE', 'WebGPU is unavailable in this runtime.', details);
    this.name = 'WebGPUUnavailableError';
  }
}

export class ModelLoadError extends AegisError {
  constructor(details?: string) {
    super('MODEL_LOAD_FAILED', 'WebLLM model loading failed.', details);
    this.name = 'ModelLoadError';
  }
}

export class InferenceFailureError extends AegisError {
  constructor(details?: string) {
    super('INFERENCE_FAILED', 'Inference failed.', details);
    this.name = 'InferenceFailureError';
  }
}

export class InferenceCancelledError extends AegisError {
  constructor(details?: string) {
    super('REQUEST_CANCELLED', 'Inference request was cancelled.', details);
    this.name = 'InferenceCancelledError';
  }
}

export class MalformedModelOutputError extends AegisError {
  constructor(details?: string) {
    super('MALFORMED_MODEL_OUTPUT', 'Model output could not be parsed into a ProposedAction.', details);
    this.name = 'MalformedModelOutputError';
  }
}

export class UnsupportedActionError extends AegisError {
  constructor(details?: string) {
    super('UNSUPPORTED_ACTION', 'The model returned an unsupported action.', details);
    this.name = 'UnsupportedActionError';
  }
}

export class WorkerFailureError extends AegisError {
  constructor(details?: string) {
    super('WORKER_FAILURE', 'The inference worker failed unexpectedly.', details);
    this.name = 'WorkerFailureError';
  }
}

export function serializeError(error: unknown): SerializableErrorShape {
  if (error instanceof AegisError) {
    return error.toJSON();
  }

  if (error instanceof Error) {
    return {
      code: 'UNKNOWN_ERROR',
      message: error.message,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: String(error),
  };
}
