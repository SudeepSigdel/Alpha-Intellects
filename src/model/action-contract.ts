import {
  ACTION_TYPES,
  ACTION_VERSION,
  type ActionProposal,
  type ModelAction,
} from '../contracts/action-schema';
import { MalformedModelOutputError, UnsupportedActionError } from '../shared/errors';

const MAX_VALUE_LENGTH = 500;

function assertNever(value: never): never {
  throw new Error(`Unhandled action type: ${String(value)}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expectedKeys: readonly string[]): boolean {
  const actualKeys = Object.keys(value).sort();
  const sortedExpectedKeys = [...expectedKeys].sort();

  return (
    actualKeys.length === sortedExpectedKeys.length &&
    actualKeys.every((key, index) => key === sortedExpectedKeys[index])
  );
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function assertString(
  value: unknown,
  fieldName: string,
): string {
  if (!isString(value)) {
    throw new MalformedModelOutputError(`${fieldName} must be a string.`);
  }

  return value;
}

function assertIdentifier(
  value: unknown,
  fieldName: string,
): string {
  const text = assertString(value, fieldName);

  if (text.trim().length === 0 || text !== text.trim()) {
    throw new MalformedModelOutputError(`${fieldName} must be a non-empty identifier.`);
  }

  return text;
}

function assertTextValue(
  value: unknown,
  fieldName: string,
): string {
  const text = assertString(value, fieldName);

  if (text.trim().length === 0 || text !== text.trim()) {
    throw new MalformedModelOutputError(`${fieldName} must be a non-empty string.`);
  }

  if (text.length > MAX_VALUE_LENGTH) {
    throw new MalformedModelOutputError(`${fieldName} is too long.`);
  }

  return text;
}

function assertScrollValue(value: unknown): string {
  const text = assertString(value, 'value');

  if (text.trim().length === 0 || text !== text.trim()) {
    throw new MalformedModelOutputError('value must be a non-empty scroll amount.');
  }

  if (text.length > MAX_VALUE_LENGTH) {
    throw new MalformedModelOutputError('value is too long.');
  }

  return text;
}

function assertSafeUrl(value: unknown): string {
  const text = assertString(value, 'url');

  if (text.trim().length === 0 || text !== text.trim()) {
    throw new MalformedModelOutputError('url must be a non-empty http or https URL.');
  }

  try {
    const parsed = new URL(text);

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new MalformedModelOutputError('url must use the http or https scheme.');
    }

    if (parsed.username !== '' || parsed.password !== '') {
      throw new MalformedModelOutputError('url must not include credentials.');
    }

    return text;
  } catch (error) {
    if (error instanceof MalformedModelOutputError) {
      throw error;
    }

    throw new MalformedModelOutputError('url must be a valid http or https URL.');
  }
}

function validateClickAction(value: Record<string, unknown>): ModelAction {
  if (!hasExactKeys(value, ['type', 'targetId'])) {
    throw new MalformedModelOutputError('CLICK actions must contain only type and targetId.');
  }

  return {
    type: 'CLICK',
    targetId: assertIdentifier(value.targetId, 'targetId'),
  };
}

function validateTypeAction(value: Record<string, unknown>): ModelAction {
  if (!hasExactKeys(value, ['type', 'targetId', 'value'])) {
    throw new MalformedModelOutputError('TYPE actions must contain type, targetId, and value.');
  }

  return {
    type: 'TYPE',
    targetId: assertIdentifier(value.targetId, 'targetId'),
    value: assertTextValue(value.value, 'value'),
  };
}

function validateSelectAction(value: Record<string, unknown>): ModelAction {
  if (!hasExactKeys(value, ['type', 'targetId', 'value'])) {
    throw new MalformedModelOutputError('SELECT actions must contain type, targetId, and value.');
  }

  return {
    type: 'SELECT',
    targetId: assertIdentifier(value.targetId, 'targetId'),
    value: assertTextValue(value.value, 'value'),
  };
}

function validateScrollAction(value: Record<string, unknown>): ModelAction {
  if (!hasExactKeys(value, ['type', 'value'])) {
    throw new MalformedModelOutputError('SCROLL actions must contain only type and value.');
  }

  return {
    type: 'SCROLL',
    value: assertScrollValue(value.value),
  };
}

function validateNavigateAction(value: Record<string, unknown>): ModelAction {
  if (!hasExactKeys(value, ['type', 'url'])) {
    throw new MalformedModelOutputError('NAVIGATE actions must contain only type and url.');
  }

  return {
    type: 'NAVIGATE',
    url: assertSafeUrl(value.url),
  };
}

export function validateModelAction(value: unknown): ModelAction {
  if (!isRecord(value)) {
    throw new MalformedModelOutputError('Model output must be a JSON object.');
  }

  if (typeof value.type !== 'string') {
    throw new MalformedModelOutputError('type must be a string.');
  }

  if (!(ACTION_TYPES as readonly string[]).includes(value.type)) {
    throw new UnsupportedActionError(`Unsupported action: ${value.type}`);
  }

  switch (value.type) {
    case 'CLICK':
      return validateClickAction(value);
    case 'TYPE':
      return validateTypeAction(value);
    case 'SELECT':
      return validateSelectAction(value);
    case 'SCROLL':
      return validateScrollAction(value);
    case 'NAVIGATE':
      return validateNavigateAction(value);
    default:
      return assertNever(value.type as never);
  }
}

export function parseModelAction(rawModelOutput: string): ModelAction {
  let parsed: unknown;

  try {
    parsed = JSON.parse(rawModelOutput);
  } catch (error) {
    throw new MalformedModelOutputError(
      error instanceof Error ? error.message : 'Model output was not valid JSON.',
    );
  }

  return validateModelAction(parsed);
}

export function createActionProposal(
  modelAction: ModelAction,
  requestId: string,
  snapshotId: string,
): ActionProposal {
  const validatedAction = validateModelAction(modelAction);
  const validatedRequestId = assertIdentifier(requestId, 'requestId');
  const validatedSnapshotId = assertIdentifier(snapshotId, 'snapshotId');

  return {
    ...validatedAction,
    version: ACTION_VERSION,
    requestId: validatedRequestId,
    snapshotId: validatedSnapshotId,
  };
}

export function isModelAction(value: unknown): value is ModelAction {
  try {
    validateModelAction(value);
    return true;
  } catch {
    return false;
  }
}
