import type { ProposedAction } from './action-schema';
import type { DOMSchema } from './dom-schema';
import type { TaskContext } from './capability-schema';

export type InferenceRequestType = 'inference/request';
export type InferenceProgressType = 'inference/progress';
export type InferenceResponseType = 'inference/response';
export type InferenceErrorType = 'inference/error';
export type InferenceCancelType = 'inference/cancel';

export interface InferenceRequestMessage {
  type: InferenceRequestType;
  requestId: string;
  goal: string;
  snapshot: DOMSchema;
  taskContext?: TaskContext;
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
  proposedAction: ProposedAction;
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
  | InferenceCancelMessage;

export interface InferenceRequestInput {
  requestId: string;
  goal: string;
  snapshot: DOMSchema;
  taskContext?: TaskContext;
}

export interface InferenceResult {
  requestId: string;
  proposedAction: ProposedAction;
  metrics: InferenceMetrics;
}
