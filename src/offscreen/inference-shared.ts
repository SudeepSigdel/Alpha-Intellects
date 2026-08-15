import { ACTION_TYPES, type ModelAction } from '../contracts/action-schema';
import type {
  InferenceCancelMessage,
  InferenceErrorMessage,
  InferenceErrorPayload,
  InferenceMetrics,
  InferenceProgressMessage,
  InferenceRequestInput,
  InferenceRequestMessage,
  InferenceResponseMessage,
  ModelPrepareRequestMessage,
  ModelReadyMessage,
  ModelStatusRequestMessage,
  ModelStatusResponseMessage,
  ModelUnloadMessage,
} from '../contracts/message-schema';
import { DEFAULT_INFERENCE_MAX_TOKENS, INFERENCE_MESSAGE_TYPES, PERSON1_MODEL_ID } from '../shared/constants';
import { serializeError } from '../shared/errors';
import { createActionProposal, parseModelAction } from '../model/action-contract';
import { buildInferencePrompt as buildActionPrompt } from '../model/action-prompt';
import { buildTaskIntentPrompt } from '../model/task-intent-prompt';
import { parsePromptTaskIntent } from '../contracts/task-intent-schema';
import type { PromptTaskIntent } from '../contracts/task-intent-schema';
import { parseBrowserTaskPlan, parseGeneratedFieldContent, type BrowserTaskPlan, type GeneratedFieldContent } from '../contracts/browser-task-plan-schema';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function buildInferencePrompt(request: InferenceRequestInput): string {
  if (request.prompt) return request.prompt;
  return request.responseKind === 'task_intent' ? buildTaskIntentPrompt(request) : buildActionPrompt(request);
}

export function parseProposedTaskPlan(rawModelOutput: string): BrowserTaskPlan {
  return parseBrowserTaskPlan(rawModelOutput);
}

export function parseProposedGeneratedContent(rawModelOutput: string): GeneratedFieldContent {
  return parseGeneratedFieldContent(rawModelOutput);
}

export function parseProposedTaskIntent(rawModelOutput: string): PromptTaskIntent {
  return parsePromptTaskIntent(rawModelOutput);
}

export function parseProposedAction(rawModelOutput: string): ModelAction {
  return parseModelAction(rawModelOutput);
}

export function getSupportedActionValues(): readonly ModelAction['type'][] {
  return ACTION_TYPES;
}


export function createModelStatusRequestMessage(requestId: string, modelId: string): ModelStatusRequestMessage {
  return { type: INFERENCE_MESSAGE_TYPES.MODEL_STATUS_REQUEST, requestId, modelId };
}

export function createModelPrepareRequestMessage(requestId: string, modelId: string): ModelPrepareRequestMessage {
  return { type: INFERENCE_MESSAGE_TYPES.MODEL_PREPARE_REQUEST, requestId, modelId };
}

export function createModelUnloadMessage(requestId: string, modelId: string): ModelUnloadMessage {
  return { type: INFERENCE_MESSAGE_TYPES.MODEL_UNLOAD, requestId, modelId };
}

export function isModelUnloadMessage(message: unknown): message is ModelUnloadMessage {
  return isObject(message) && message.type === INFERENCE_MESSAGE_TYPES.MODEL_UNLOAD && typeof message.requestId === 'string' && typeof message.modelId === 'string';
}

export function isModelStatusRequestMessage(message: unknown): message is ModelStatusRequestMessage {
  return isObject(message) && message.type === INFERENCE_MESSAGE_TYPES.MODEL_STATUS_REQUEST && typeof message.requestId === 'string' && typeof message.modelId === 'string';
}

export function isModelStatusResponseMessage(message: unknown): message is ModelStatusResponseMessage {
  return isObject(message) && message.type === INFERENCE_MESSAGE_TYPES.MODEL_STATUS_RESPONSE && typeof message.requestId === 'string' && typeof message.cached === 'boolean';
}

export function isModelPrepareRequestMessage(message: unknown): message is ModelPrepareRequestMessage {
  return isObject(message) && message.type === INFERENCE_MESSAGE_TYPES.MODEL_PREPARE_REQUEST && typeof message.requestId === 'string' && typeof message.modelId === 'string';
}

export function isModelReadyMessage(message: unknown): message is ModelReadyMessage {
  return isObject(message) && message.type === INFERENCE_MESSAGE_TYPES.MODEL_READY && typeof message.requestId === 'string' && message.cached === true;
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
    prompt: input.prompt,
    responseKind: input.responseKind,
    modelId: input.modelId,
  };
}

export function createInferenceResponseMessage(
  requestId: string,
  result: ModelAction | PromptTaskIntent | BrowserTaskPlan | GeneratedFieldContent,
  metrics: InferenceMetrics,
  responseKind: InferenceRequestInput['responseKind'] = 'action',
): InferenceResponseMessage {
  if (responseKind === 'task_intent') {
    return { type: INFERENCE_MESSAGE_TYPES.RESPONSE, requestId, responseKind, taskIntent: result as PromptTaskIntent, metrics };
  }
  if (responseKind === 'task_plan') {
    return { type: INFERENCE_MESSAGE_TYPES.RESPONSE, requestId, responseKind, taskPlan: result as BrowserTaskPlan, metrics };
  }
  if (responseKind === 'generated_content') {
    return { type: INFERENCE_MESSAGE_TYPES.RESPONSE, requestId, responseKind, generatedContent: result as GeneratedFieldContent, metrics };
  }
  return { type: INFERENCE_MESSAGE_TYPES.RESPONSE, requestId, responseKind: 'action', modelAction: result as ModelAction, metrics };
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

export function isInferenceRequestMessage(message: unknown): message is InferenceRequestMessage {
  return (
    isObject(message) &&
    message.type === INFERENCE_MESSAGE_TYPES.REQUEST &&
    typeof message.requestId === 'string' &&
    typeof message.goal === 'string' &&
    isObject(message.snapshot) &&
    (message.prompt === undefined || (typeof message.prompt === 'string' && message.prompt.trim().length > 0)) &&
    (message.responseKind === undefined || ['action', 'task_intent', 'task_plan', 'generated_content'].includes(message.responseKind as string))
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
  if (!isObject(message) || message.type !== INFERENCE_MESSAGE_TYPES.RESPONSE || typeof message.requestId !== 'string') {
    return false;
  }
  if (message.responseKind === 'task_intent') return isObject(message.taskIntent);
  if (message.responseKind === 'task_plan') return isObject(message.taskPlan);
  if (message.responseKind === 'generated_content') return isObject(message.generatedContent);
  if (message.responseKind === 'action' || message.responseKind === undefined) {
    return isObject(message.modelAction);
  }
  return false;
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

export { createActionProposal, parseModelAction, DEFAULT_INFERENCE_MAX_TOKENS, PERSON1_MODEL_ID };
