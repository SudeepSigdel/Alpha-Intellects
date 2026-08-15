import type { PromptTaskIntent } from '../contracts/task-intent-schema';
import type { InferenceRequestInput } from '../contracts/message-schema';
import { buildTaskIntentPrompt } from '../model/task-intent-prompt';
import { domSnapshotToContext } from '../model/DOMContextAdapter';
import type { ExtensionController } from '../sidepanel/ExtensionController';
import { derivePromptTaskContext } from './prompt-task-context';

export interface PromptTaskAnalysis {
  intent: PromptTaskIntent;
  prompt: string;
  request: InferenceRequestInput;
  domContext: string;
  source: 'deterministic';
}

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `task-context-${crypto.randomUUID()}`;
  }
  return `task-context-${Date.now()}-${Math.floor(Math.random() * 100_000)}`;
}

export async function analyzePromptTask(
  goal: string,
  controller: Pick<ExtensionController, 'extractDOMSnapshot'>,
): Promise<PromptTaskAnalysis> {
  const snapshot = await controller.extractDOMSnapshot();
  const request: InferenceRequestInput = {
    requestId: createRequestId(),
    goal: goal.trim(),
    snapshot,
    responseKind: 'task_intent',
  };
  const prompt = buildTaskIntentPrompt(request);
  return {
    intent: derivePromptTaskContext(goal, snapshot),
    prompt,
    request: { ...request, prompt },
    domContext: domSnapshotToContext(snapshot),
    source: 'deterministic',
  };
}
