import type { PageMode } from './page-capability-schema';

export type TaskPlanCommit = 'NONE' | 'SUBMIT' | 'SEND';
export type TaskPlanIssueCode = 'MISSING_VALUE' | 'MISSING_REQUIRED_FIELD' | 'UNSUPPORTED_OPERATION' | 'AMBIGUOUS_FIELD';

export interface TaskPlanIssue {
  code: TaskPlanIssueCode;
  field: string;
  message: string;
}

export type TaskPlanStep =
  | { operation: 'TYPE_EXACT'; targetField: string; value: string }
  | { operation: 'GENERATE_AND_TYPE'; targetField: string; instruction: string }
  | { operation: 'SELECT'; targetField: string; value: string }
  | { operation: 'SET_CHECKED'; targetField: string; checked: boolean };

export interface BrowserTaskPlan {
  pageMode: PageMode;
  steps: TaskPlanStep[];
  commit: TaskPlanCommit;
  unresolved: TaskPlanIssue[];
  reason: string;
}

export interface GeneratedFieldContent {
  text: string;
}

const PAGE_MODES: PageMode[] = ['MAIL_COMPOSER', 'CONTACT_FORM', 'GENERAL_FORM', 'GENERAL_PAGE'];
const COMMITS: TaskPlanCommit[] = ['NONE', 'SUBMIT', 'SEND'];
const ISSUE_CODES: TaskPlanIssueCode[] = ['MISSING_VALUE', 'MISSING_REQUIRED_FIELD', 'UNSUPPORTED_OPERATION', 'AMBIGUOUS_FIELD'];
const STEP_OPERATIONS = ['TYPE_EXACT', 'GENERATE_AND_TYPE', 'SELECT', 'SET_CHECKED'] as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function string(value: unknown, field: string, max = 8_000): string {
  if (typeof value !== 'string') throw new Error(`${field} must be a string.`);
  if (value.length > max) throw new Error(`${field} is too long.`);
  return value;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], field: string): void {
  const actual = Object.keys(value).sort();
  if (actual.length !== keys.length || !keys.every((key) => actual.includes(key))) {
    throw new Error(`${field} must contain exactly: ${keys.join(', ')}.`);
  }
}

export function validateBrowserTaskPlan(value: unknown): BrowserTaskPlan {
  if (!record(value)) throw new Error('Task plan must be a JSON object.');
  exactKeys(value, ['pageMode', 'steps', 'commit', 'unresolved', 'reason'], 'Task plan');
  if (typeof value.pageMode !== 'string' || !PAGE_MODES.includes(value.pageMode as PageMode)) throw new Error('pageMode is invalid.');
  if (typeof value.commit !== 'string' || !COMMITS.includes(value.commit as TaskPlanCommit)) throw new Error('commit is invalid.');
  if (!Array.isArray(value.steps) || value.steps.length > 50) throw new Error('steps must contain at most 50 entries.');
  if (!Array.isArray(value.unresolved) || value.unresolved.length > 50) throw new Error('unresolved must contain at most 50 entries.');

  const steps = value.steps.map((entry, index): TaskPlanStep => {
    if (!record(entry) || typeof entry.operation !== 'string' || !STEP_OPERATIONS.includes(entry.operation as typeof STEP_OPERATIONS[number])) {
      throw new Error(`steps[${index}].operation is invalid.`);
    }
    const targetField = string(entry.targetField, `steps[${index}].targetField`, 500).trim();
    if (!targetField) throw new Error(`steps[${index}].targetField is empty.`);
    if (entry.operation === 'SET_CHECKED') {
      exactKeys(entry, ['operation', 'targetField', 'checked'], `steps[${index}]`);
      if (typeof entry.checked !== 'boolean') throw new Error(`steps[${index}].checked must be boolean.`);
      return { operation: entry.operation, targetField, checked: entry.checked };
    }
    if (entry.operation === 'GENERATE_AND_TYPE') {
      exactKeys(entry, ['operation', 'targetField', 'instruction'], `steps[${index}]`);
      return { operation: entry.operation, targetField, instruction: string(entry.instruction, `steps[${index}].instruction`).trim() };
    }
    exactKeys(entry, ['operation', 'targetField', 'value'], `steps[${index}]`);
    return { operation: entry.operation as 'TYPE_EXACT' | 'SELECT', targetField, value: string(entry.value, `steps[${index}].value`) };
  });

  const unresolved = value.unresolved.map((entry, index): TaskPlanIssue => {
    if (!record(entry)) throw new Error(`unresolved[${index}] must be an object.`);
    exactKeys(entry, ['code', 'field', 'message'], `unresolved[${index}]`);
    if (typeof entry.code !== 'string' || !ISSUE_CODES.includes(entry.code as TaskPlanIssueCode)) throw new Error(`unresolved[${index}].code is invalid.`);
    return {
      code: entry.code as TaskPlanIssueCode,
      field: string(entry.field, `unresolved[${index}].field`, 500),
      message: string(entry.message, `unresolved[${index}].message`, 2_000),
    };
  });

  return {
    pageMode: value.pageMode as PageMode,
    steps,
    commit: value.commit as TaskPlanCommit,
    unresolved,
    reason: string(value.reason, 'reason', 4_000),
  };
}

export function parseBrowserTaskPlan(raw: string): BrowserTaskPlan {
  return validateBrowserTaskPlan(JSON.parse(raw));
}

export function validateGeneratedFieldContent(value: unknown): GeneratedFieldContent {
  if (!record(value)) throw new Error('Generated content must be a JSON object.');
  exactKeys(value, ['text'], 'Generated content');
  return { text: string(value.text, 'text', 8_000) };
}

export function parseGeneratedFieldContent(raw: string): GeneratedFieldContent {
  return validateGeneratedFieldContent(JSON.parse(raw));
}
