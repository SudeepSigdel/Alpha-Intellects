import { ModelError } from './errors';
import type { ModelRequest } from './types';

export const validateModelRequest = (request: ModelRequest): void => {
  if (!request || typeof request !== 'object') {
    throw new ModelError('INVALID_REQUEST', 'Model request must be an object');
  }

  if (typeof request.task !== 'string' || request.task.trim().length === 0) {
    throw new ModelError('INVALID_REQUEST', 'Model request.task must be a non-empty string');
  }

  if (request.context !== undefined && typeof request.context !== 'string') {
    throw new ModelError('INVALID_REQUEST', 'Model request.context must be a string when provided');
  }
};

export type { Model, ModelRequest } from './types';
