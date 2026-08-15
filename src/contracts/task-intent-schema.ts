import type { SuppliedFormField } from './form-task-schema';

export type PromptTaskKind = 'EMAIL' | 'FORM' | 'ACTION' | 'READ' | 'BLOCKED';

/**
 * Fixed-shape output used by the local SLM when converting one natural-language
 * instruction into deterministic browser-task context. A fixed shape is easier
 * for small grammar-constrained models than a deeply nested oneOf schema.
 */
export interface PromptTaskIntent {
  kind: PromptTaskKind;
  recipients: string;
  subject: string;
  message: string;
  fields: SuppliedFormField[];
  submit: boolean;
  reason: string;
}

const TASK_KINDS: readonly PromptTaskKind[] = ['EMAIL', 'FORM', 'ACTION', 'READ', 'BLOCKED'];
const MAX_TEXT_LENGTH = 4_000;
const MAX_FIELDS = 50;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`${field} must be a string.`);
  if (value.length > MAX_TEXT_LENGTH) throw new Error(`${field} is too long.`);
  return value;
}

export function validatePromptTaskIntent(value: unknown): PromptTaskIntent {
  if (!isRecord(value)) throw new Error('Task intent must be a JSON object.');
  const expectedKeys = ['kind', 'recipients', 'subject', 'message', 'fields', 'submit', 'reason'];
  const keys = Object.keys(value).sort();
  if (keys.length !== expectedKeys.length || !expectedKeys.every((key) => keys.includes(key))) {
    throw new Error(`Task intent must contain exactly: ${expectedKeys.join(', ')}.`);
  }
  if (typeof value.kind !== 'string' || !TASK_KINDS.includes(value.kind as PromptTaskKind)) {
    throw new Error('Task intent kind is invalid.');
  }
  if (!Array.isArray(value.fields) || value.fields.length > MAX_FIELDS) {
    throw new Error('Task intent fields must be an array with at most 50 entries.');
  }
  const fields = value.fields.map((entry, index) => {
    if (!isRecord(entry) || Object.keys(entry).length !== 2 || !('field' in entry) || !('value' in entry)) {
      throw new Error(`fields[${index}] must contain exactly field and value.`);
    }
    const field = readString(entry.field, `fields[${index}].field`).trim();
    if (!field) throw new Error(`fields[${index}].field must not be empty.`);
    return { field, value: readString(entry.value, `fields[${index}].value`) };
  });
  if (typeof value.submit !== 'boolean') throw new Error('submit must be a boolean.');

  return {
    kind: value.kind as PromptTaskKind,
    recipients: readString(value.recipients, 'recipients'),
    subject: readString(value.subject, 'subject'),
    message: readString(value.message, 'message'),
    fields,
    submit: value.submit,
    reason: readString(value.reason, 'reason'),
  };
}

export function parsePromptTaskIntent(raw: string): PromptTaskIntent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Task intent was not valid JSON.', {
      cause: error,
    });
  }
  return validatePromptTaskIntent(parsed);
}
