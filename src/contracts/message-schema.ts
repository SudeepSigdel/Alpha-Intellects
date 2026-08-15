import type { ModelAction } from './action-schema';
import type { DOMSchema } from './dom-schema';
import type { TaskContext } from './capability-schema';
import type { PromptTaskIntent } from './task-intent-schema';
import type { BrowserTaskPlan, GeneratedFieldContent } from './browser-task-plan-schema';

export type InferenceRequestType = 'inference/request';
export type InferenceProgressType = 'inference/progress';
export type InferenceResponseType = 'inference/response';
export type InferenceErrorType = 'inference/error';
export type InferenceCancelType = 'inference/cancel';

export type ModelStatusRequestType = 'model/status-request';
export type ModelStatusResponseType = 'model/status-response';
export type ModelPrepareRequestType = 'model/prepare-request';
export type ModelReadyType = 'model/ready';
export type ModelUnloadType = 'model/unload';

export interface ModelStatusRequestMessage {
  type: ModelStatusRequestType;
  requestId: string;
  modelId: string;
}

export interface ModelStatusResponseMessage {
  type: ModelStatusResponseType;
  requestId: string;
  modelId: string;
  cached: boolean;
}

export interface ModelPrepareRequestMessage {
  type: ModelPrepareRequestType;
  requestId: string;
  modelId: string;
}

export interface ModelReadyMessage {
  type: ModelReadyType;
  requestId: string;
  modelId: string;
  cached: true;
}

export interface ModelUnloadMessage {
  type: ModelUnloadType;
  requestId: string;
  modelId: string;
}

export type InferenceResponseKind = 'action' | 'task_intent' | 'task_plan' | 'generated_content';

export interface InferenceRequestMessage {
  type: InferenceRequestType;
  requestId: string;
  goal: string;
  snapshot: DOMSchema;
  taskContext?: TaskContext;
  prompt?: string;
  responseKind?: InferenceResponseKind;
  modelId?: string;
}

export interface InferenceProgressMessage {
  type: InferenceProgressType;
  requestId: string;
  phase: 'initializing' | 'loading-model' | 'generating' | 'parsing' | 'complete';
  text: string;
  progress?: number;
  timeElapsed: number;
  modelId?: string;
}

export interface InferenceMetrics {
  modelId: string;
  initMs?: number;
  inferenceMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  tokensPerSecond?: number;
}

export interface InferenceResponseMessage {
  type: InferenceResponseType;
  requestId: string;
  responseKind?: InferenceResponseKind;
  modelAction?: ModelAction;
  taskIntent?: PromptTaskIntent;
  taskPlan?: BrowserTaskPlan;
  generatedContent?: GeneratedFieldContent;
  metrics: InferenceMetrics;
}

export interface InferenceErrorPayload {
  code: string;
  message: string;
  details?: string;
}

export interface InferenceErrorMessage {
  type: InferenceErrorType;
  requestId: string;
  error: InferenceErrorPayload;
  metrics?: InferenceMetrics;
}

export interface InferenceCancelMessage {
  type: InferenceCancelType;
  requestId: string;
  reason?: string;
}

export type InferenceWorkerMessage =
  | InferenceRequestMessage
  | InferenceProgressMessage
  | InferenceResponseMessage
  | InferenceErrorMessage
  | InferenceCancelMessage
  | ModelStatusRequestMessage
  | ModelStatusResponseMessage
  | ModelPrepareRequestMessage
  | ModelReadyMessage
  | ModelUnloadMessage;

export interface InferenceRequestInput {
  requestId: string;
  goal: string;
  snapshot: DOMSchema;
  taskContext?: TaskContext;
  prompt?: string;
  responseKind?: InferenceResponseKind;
  modelId?: string;
}

export interface InferenceResult {
  requestId: string;
  responseKind?: InferenceResponseKind;
  modelAction?: ModelAction;
  taskIntent?: PromptTaskIntent;
  taskPlan?: BrowserTaskPlan;
  generatedContent?: GeneratedFieldContent;
  metrics: InferenceMetrics;
}
