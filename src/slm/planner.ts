import type { BrowserAction } from '../browser/types';
import type { TaskContext } from '../contracts/capability-schema';
import type { InferenceRequestInput } from '../contracts/message-schema';
import { buildInferencePrompt } from '../model/action-prompt';
import { domSnapshotToContext } from '../model/DOMContextAdapter';
import { ExtensionController } from '../sidepanel/ExtensionController';

export type AgentAction = BrowserAction & {
  reasoning: string;
};

export interface ReadyPlanningResult {
  status: 'ready';
  request: InferenceRequestInput;
  prompt: string;
  domContext: string;
  domError: null;
}

export interface BlockedPlanningResult {
  status: 'blocked';
  request: null;
  prompt: null;
  domContext: null;
  domError: string;
}

export interface EmptyPlanningResult {
  status: 'empty';
  request: null;
  prompt: null;
  domContext: null;
  domError: null;
}

export type PlanningResult = ReadyPlanningResult | BlockedPlanningResult | EmptyPlanningResult;

export interface PlannerOptions {
  controller?: Pick<ExtensionController, 'extractDOMSnapshot'>;
  requestId?: string;
  taskContext?: TaskContext;
  completedActions?: readonly string[];
  blockedActions?: readonly string[];
}

const DEFAULT_TASK_CONTEXT: TaskContext = {
  task_type: 'browser_action_proposal',
  allowed_capabilities: ['CLICK', 'TYPE', 'SELECT', 'SCROLL', 'NAVIGATE'],
  denied_capabilities: ['UPLOAD', 'PAYMENT', 'SEND_EMAIL', 'FILE_READ'],
};

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `inference-${crypto.randomUUID()}`;
  }

  return `inference-${Date.now()}-${Math.floor(Math.random() * 100_000)}`;
}

export async function planActions(goal: string, options: PlannerOptions = {}): Promise<PlanningResult> {
  console.log('[planner] received goal:', goal);

  const normalizedGoal = goal.trim();
  if (!normalizedGoal) {
    console.log('[planner] goal is empty, returning no inference prompt');
    return {
      status: 'empty',
      request: null,
      prompt: null,
      domContext: null,
      domError: null,
    };
  }

  try {
    const controller = options.controller ?? new ExtensionController();
    const snapshot = await controller.extractDOMSnapshot();
    const domContext = domSnapshotToContext(snapshot);

    const promptInput: InferenceRequestInput = {
      requestId: options.requestId ?? createRequestId(),
      goal: normalizedGoal,
      snapshot,
      taskContext: {
        ...DEFAULT_TASK_CONTEXT,
        ...options.taskContext,
        completed_actions: options.completedActions ?? [],
        blocked_actions: options.blockedActions ?? [],
      },
    };

    const prompt = buildInferencePrompt(promptInput);
    const request: InferenceRequestInput = {
      ...promptInput,
      prompt,
    };

    console.log('[planner] extracted DOM snapshot:', snapshot);
    console.log('[planner] DOM context:\n' + domContext);
    console.log('[planner] inference request:', request);
    console.log('[planner] final inference prompt:\n' + prompt);

    return {
      status: 'ready',
      request,
      prompt,
      domContext,
      domError: null,
    };
  } catch (error) {
    const domError = error instanceof Error ? error.message : 'Unknown DOM extraction failure';
    console.log('[planner] DOM extraction failed; refusing to build a prompt:', domError);

    return {
      status: 'blocked',
      request: null,
      prompt: null,
      domContext: null,
      domError,
    };
  }
}
