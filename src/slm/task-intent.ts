import type { PromptTaskIntent } from '../contracts/task-intent-schema';
import type { InferenceRequestInput } from '../contracts/message-schema';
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
  const domContext = domSnapshotToContext(snapshot);
  const intent = derivePromptTaskContext(goal, snapshot);
  const prompt = [
    'PROMPT TASK ANALYSIS',
    `User instruction: ${goal.trim()}`,
    '',
    'Derived structured context:',
    JSON.stringify(intent, null, 2),
    '',
    'Current semantic DOM:',
    domContext,
  ].join('\n');
  return {
    intent,
    prompt,
    request: { ...request, prompt },
    domContext,
    source: 'deterministic',
  };
}
