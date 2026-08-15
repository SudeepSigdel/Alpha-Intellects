import type { BrowserAction } from '../browser/types';
import type { DOMSnapshot } from '../contracts/dom-schema';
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
  denied_capabilities: ['UPLOAD', 'PAYMENT', 'FILE_READ'],
};

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `inference-${crypto.randomUUID()}`;
  }

  return `inference-${Date.now()}-${Math.floor(Math.random() * 100_000)}`;
}


export function createDeterministicExecutionPlan(
  goal: string,
  snapshot: DOMSnapshot,
  requestId = createRequestId(),
): ReadyPlanningResult {
  const domContext = domSnapshotToContext(snapshot);
  return {
    status: 'ready',
    request: {
      requestId,
      goal: goal.trim(),
      snapshot,
      taskContext: {
        ...DEFAULT_TASK_CONTEXT,
        task_type: 'deterministic_form_execution',
        completed_actions: [],
        blocked_actions: [],
      },
    },
    prompt: '',
    domContext,
    domError: null,
  };
}

export async function planActions(goal: string, options: PlannerOptions = {}): Promise<PlanningResult> {
  if (import.meta.env.DEV) console.log('[planner] received goal length:', goal.length);

  const normalizedGoal = goal.trim();
  if (!normalizedGoal) {
    if (import.meta.env.DEV) console.log('[planner] goal is empty, returning no inference prompt');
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

    if (import.meta.env.DEV) {
      console.log('[planner] prepared inference request:', {
        requestId: request.requestId,
        snapshotId: snapshot.snapshotId,
        elementCount: snapshot.elements.length,
        promptLength: prompt.length,
      });
    }

    return {
      status: 'ready',
      request,
      prompt,
      domContext,
      domError: null,
    };
  } catch (error) {
    const domError = error instanceof Error ? error.message : 'Unknown DOM extraction failure';
    if (import.meta.env.DEV) console.log('[planner] DOM extraction failed; refusing to build a prompt:', domError);

    return {
      status: 'blocked',
      request: null,
      prompt: null,
      domContext: null,
      domError,
    };
  }
}
