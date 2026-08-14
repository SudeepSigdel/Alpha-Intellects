import {
  ACTION_VERSION,
  type ActionProposal,
  type ActionType,
  type ClickActionProposal,
  type NavigateActionProposal,
  type ScrollActionProposal,
  type SelectActionProposal,
  type TypeActionProposal,
} from '../contracts/action-schema';
import { MalformedModelOutputError } from '../shared/errors';
import type { ValidationResult } from './security-types';

const MAX_VALUE_LENGTH = 500;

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

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim() === value;
}

function readMetadata(value: Record<string, unknown>): {
  version: typeof ACTION_VERSION;
  requestId: string;
  snapshotId: string;
} {
  const requestId = value.requestId;
  const snapshotId = value.snapshotId;

  if (
    value.version !== ACTION_VERSION ||
    !isNonEmptyString(requestId) ||
    !isNonEmptyString(snapshotId)
  ) {
    throw new MalformedModelOutputError('Action metadata is invalid.');
  }

  return {
    version: ACTION_VERSION,
    requestId,
    snapshotId,
  };
}

function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.username === '' &&
      parsed.password === ''
    );
  } catch {
    return false;
  }
}

function validateClickAction(value: Record<string, unknown>): ClickActionProposal {
  const targetId = value.targetId;

  if (!hasExactKeys(value, ['version', 'requestId', 'snapshotId', 'type', 'targetId'])) {
    throw new MalformedModelOutputError('CLICK proposals must contain only version, requestId, snapshotId, type, and targetId.');
  }

  const metadata = readMetadata(value);

  if (!isNonEmptyString(targetId)) {
    throw new MalformedModelOutputError('CLICK proposals require a targetId.');
  }

  return {
    ...metadata,
    type: 'CLICK',
    targetId,
  };
}

function validateTypeAction(value: Record<string, unknown>): TypeActionProposal {
  const targetId = value.targetId;
  const typedValue = value.value;

  if (!hasExactKeys(value, ['version', 'requestId', 'snapshotId', 'type', 'targetId', 'value'])) {
    throw new MalformedModelOutputError('TYPE proposals must contain only version, requestId, snapshotId, type, targetId, and value.');
  }

  const metadata = readMetadata(value);

  if (!isNonEmptyString(targetId) || !isNonEmptyString(typedValue)) {
    throw new MalformedModelOutputError('TYPE proposals require a targetId and value.');
  }

  if (typedValue.length > MAX_VALUE_LENGTH) {
    throw new MalformedModelOutputError('TYPE proposals require a value no longer than 500 characters.');
  }

  return {
    ...metadata,
    type: 'TYPE',
    targetId,
    value: typedValue,
  };
}

function validateSelectAction(value: Record<string, unknown>): SelectActionProposal {
  const targetId = value.targetId;
  const selectValue = value.value;

  if (!hasExactKeys(value, ['version', 'requestId', 'snapshotId', 'type', 'targetId', 'value'])) {
    throw new MalformedModelOutputError('SELECT proposals must contain only version, requestId, snapshotId, type, targetId, and value.');
  }

  const metadata = readMetadata(value);

  if (!isNonEmptyString(targetId) || !isNonEmptyString(selectValue)) {
    throw new MalformedModelOutputError('SELECT proposals require a targetId and value.');
  }

  if (selectValue.length > MAX_VALUE_LENGTH) {
    throw new MalformedModelOutputError('SELECT proposals require a value no longer than 500 characters.');
  }

  return {
    ...metadata,
    type: 'SELECT',
    targetId,
    value: selectValue,
  };
}

function validateScrollAction(value: Record<string, unknown>): ScrollActionProposal {
  const scrollValue = value.value;

  if (!hasExactKeys(value, ['version', 'requestId', 'snapshotId', 'type', 'value'])) {
    throw new MalformedModelOutputError('SCROLL proposals must contain only version, requestId, snapshotId, type, and value.');
  }

  const metadata = readMetadata(value);

  if (!isNonEmptyString(scrollValue)) {
    throw new MalformedModelOutputError('SCROLL proposals require a value.');
  }

  if (scrollValue.length > MAX_VALUE_LENGTH) {
    throw new MalformedModelOutputError('SCROLL proposals require a value no longer than 500 characters.');
  }

  return {
    ...metadata,
    type: 'SCROLL',
    value: scrollValue,
  };
}

function validateNavigateAction(value: Record<string, unknown>): NavigateActionProposal {
  const url = value.url;
  const metadata = readMetadata(value);

  if (!isNonEmptyString(url)) {
    throw new MalformedModelOutputError('NAVIGATE proposals require a url.');
  }

  return {
    ...metadata,
    type: 'NAVIGATE',
    url,
  };
}

export function validateAction(raw: unknown): ValidationResult {
  if (!isRecord(raw)) {
    return {
      ok: false,
      reasonCode: 'INVALID_PROPOSAL',
    };
  }

  if (typeof raw.type !== 'string') {
    return {
      ok: false,
      reasonCode: 'INVALID_PROPOSAL',
    };
  }

  const type = raw.type as ActionType;

  switch (type) {
    case 'CLICK':
      try {
        return { ok: true, action: validateClickAction(raw) };
      } catch {
        return { ok: false, reasonCode: 'INVALID_PROPOSAL' };
      }
    case 'TYPE':
      try {
        return { ok: true, action: validateTypeAction(raw) };
      } catch {
        return { ok: false, reasonCode: 'INVALID_PROPOSAL' };
      }
    case 'SELECT':
      try {
        return { ok: true, action: validateSelectAction(raw) };
      } catch {
        return { ok: false, reasonCode: 'INVALID_PROPOSAL' };
      }
    case 'SCROLL':
      try {
        return { ok: true, action: validateScrollAction(raw) };
      } catch {
        return { ok: false, reasonCode: 'INVALID_PROPOSAL' };
      }
    case 'NAVIGATE':
      if (!hasExactKeys(raw, ['version', 'requestId', 'snapshotId', 'type', 'url'])) {
        return { ok: false, reasonCode: 'INVALID_PROPOSAL' };
      }

      if (!isNonEmptyString(raw.url)) {
        return { ok: false, reasonCode: 'INVALID_PROPOSAL' };
      }

      if (!isSafeHttpUrl(raw.url)) {
        return { ok: false, reasonCode: 'UNSAFE_URL' };
      }

      try {
        return { ok: true, action: validateNavigateAction(raw) };
      } catch {
        return { ok: false, reasonCode: 'INVALID_PROPOSAL' };
      }
    default:
      return {
        ok: false,
        reasonCode: 'UNKNOWN_ACTION',
      };
  }
}

export function isActionProposal(value: unknown): value is ActionProposal {
  return validateAction(value).ok;
}
