import type { ProposedAction } from '../contracts/action-schema';
import type {
  InferenceCancelMessage,
  InferenceErrorMessage,
  InferenceErrorPayload,
  InferenceMetrics,
  InferenceProgressMessage,
  InferenceRequestInput,
  InferenceRequestMessage,
  InferenceResponseMessage,
} from '../contracts/message-schema';
import { DEFAULT_INFERENCE_MAX_TOKENS, INFERENCE_MESSAGE_TYPES, PERSON1_MODEL_ID } from '../shared/constants';
import { MalformedModelOutputError, UnsupportedActionError, serializeError } from '../shared/errors';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeAction(value: unknown): ProposedAction['action'] | null {
  const action = normalizeString(value)?.toUpperCase();
  switch (action) {
    case 'CLICK':
    case 'TYPE':
    case 'SELECT':
    case 'SCROLL':
    case 'NAVIGATE':
      return action;
    default:
      return null;
  }
}

export function buildInferencePrompt(request: InferenceRequestInput): string {
  return [
    'You are a browser action proposal model.',
    'Return exactly one JSON object with the keys action, target_id, optional value, and optional reasoning.',
    'Do not include markdown, code fences, backticks, or commentary.',
    'Allowed action values are CLICK, TYPE, SELECT, SCROLL, and NAVIGATE.',
    'Use the semantic snapshot as the only page representation.',
    '',
    `Request ID: ${request.requestId}`,
    `User goal: ${request.goal}`,
    '',
    'Task context:',
    request.taskContext ? JSON.stringify(request.taskContext, null, 2) : '{}',
    '',
    'Semantic DOM snapshot:',
    JSON.stringify(request.snapshot, null, 2),
  ].join('\n');
}

export function parseProposedAction(rawModelOutput: string): ProposedAction {
  const trimmed = rawModelOutput.trim();
  const candidate = trimmed.startsWith('```')
    ? trimmed.replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
    : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const jsonText = firstBrace >= 0 && lastBrace > firstBrace ? candidate.slice(firstBrace, lastBrace + 1) : candidate;

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    throw new MalformedModelOutputError(
      error instanceof Error ? error.message : 'Model output was not valid JSON.',
    );
  }

  if (!isObject(parsed)) {
    throw new MalformedModelOutputError('Model output must be a JSON object.');
  }

  const allowedKeys = new Set(['action', 'target_id', 'value', 'reasoning']);
  for (const key of Object.keys(parsed)) {
    if (!allowedKeys.has(key)) {
      throw new MalformedModelOutputError(`Unexpected field: ${key}`);
    }
  }

  const action = normalizeAction(parsed.action);
  if (!action) {
    throw new UnsupportedActionError(`Unsupported action: ${String(parsed.action)}`);
  }

  const targetId = normalizeString(parsed.target_id);
  if (!targetId) {
    throw new MalformedModelOutputError('target_id must be a non-empty string.');
  }

  const proposedAction: ProposedAction = {
    action,
    target_id: targetId,
  };

  const value = normalizeString(parsed.value);
  const reasoning = normalizeString(parsed.reasoning);

  if (value) {
    proposedAction.value = value;
  }

  if (reasoning) {
    proposedAction.reasoning = reasoning;
  }

  return proposedAction;
}

export function calculateTokensPerSecond(tokens: number | undefined, inferenceMs: number): number | undefined {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens < 0 || inferenceMs <= 0) {
    return undefined;
  }

  return tokens / (inferenceMs / 1000);
}

export function createInferenceRequestMessage(input: InferenceRequestInput): InferenceRequestMessage {
  return {
    type: INFERENCE_MESSAGE_TYPES.REQUEST,
    requestId: input.requestId,
    goal: input.goal,
    snapshot: input.snapshot,
    taskContext: input.taskContext,
  };
}

export function createInferenceResponseMessage(
  requestId: string,
  proposedAction: ProposedAction,
  metrics: InferenceMetrics,
): InferenceResponseMessage {
  return {
    type: INFERENCE_MESSAGE_TYPES.RESPONSE,
    requestId,
    proposedAction,
    metrics,
  };
}

export function createInferenceProgressMessage(
  requestId: string,
  phase: InferenceProgressMessage['phase'],
  text: string,
  timeElapsed: number,
  progress?: number,
  modelId?: string,
): InferenceProgressMessage {
  return {
    type: INFERENCE_MESSAGE_TYPES.PROGRESS,
    requestId,
    phase,
    text,
    timeElapsed,
    progress,
    modelId,
  };
}

export function createInferenceErrorMessage(
  requestId: string,
  error: unknown,
  metrics?: InferenceMetrics,
): InferenceErrorMessage {
  return {
    type: INFERENCE_MESSAGE_TYPES.ERROR,
    requestId,
    error: serializeError(error),
    metrics,
  };
}

export function serializeInferenceMessage<T>(message: T): T {
  return JSON.parse(JSON.stringify(message)) as T;
}

export function getSupportedActionValues(): readonly ProposedAction['action'][] {
  return ['CLICK', 'TYPE', 'SELECT', 'SCROLL', 'NAVIGATE'] as const;
}

export function isInferenceRequestMessage(message: unknown): message is InferenceRequestMessage {
  return (
    isObject(message) &&
    message.type === INFERENCE_MESSAGE_TYPES.REQUEST &&
    typeof message.requestId === 'string' &&
    typeof message.goal === 'string' &&
    isObject(message.snapshot)
  );
}

export function isInferenceCancelMessage(message: unknown): message is InferenceCancelMessage {
  return (
    isObject(message) &&
    message.type === INFERENCE_MESSAGE_TYPES.CANCEL &&
    typeof message.requestId === 'string'
  );
}

export function isInferenceErrorMessage(message: unknown): message is InferenceErrorMessage {
  return isObject(message) && message.type === INFERENCE_MESSAGE_TYPES.ERROR;
}

export function isInferenceResponseMessage(message: unknown): message is InferenceResponseMessage {
  return isObject(message) && message.type === INFERENCE_MESSAGE_TYPES.RESPONSE;
}

export function isInferenceProgressMessage(message: unknown): message is InferenceProgressMessage {
  return isObject(message) && message.type === INFERENCE_MESSAGE_TYPES.PROGRESS;
}

export function createCancelledErrorPayload(message = 'Inference request was cancelled.'): InferenceErrorPayload {
  return {
    code: 'REQUEST_CANCELLED',
    message,
  };
}

export { DEFAULT_INFERENCE_MAX_TOKENS, PERSON1_MODEL_ID };
