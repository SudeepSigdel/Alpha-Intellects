import type { InferenceRequestInput } from '../contracts/message-schema';
import type { DOMElement, DOMSnapshot } from '../contracts/dom-schema';
import type { PromptTaskIntent } from '../contracts/task-intent-schema';
import { domSnapshotToContext } from '../model/DOMContextAdapter';
import { getLocalModelManager } from '../model/local-model-manager';
import { buildTaskIntentPrompt } from '../model/task-intent-prompt';
import type { ExtensionController } from '../sidepanel/ExtensionController';
import { derivePromptTaskContext } from './prompt-task-context';
import { guardPromptTaskIntent } from './task-intent-policy';

export interface PromptTaskAnalysis {
  intent: PromptTaskIntent;
  prompt: string;
  request: InferenceRequestInput;
  domContext: string;
  source: 'slm' | 'deterministic-fallback';
}

export interface TaskIntentModel {
  inferTaskIntent(request: InferenceRequestInput): Promise<PromptTaskIntent>;
}

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `task-context-${crypto.randomUUID()}`;
  }
  return `task-context-${Date.now()}-${Math.floor(Math.random() * 100_000)}`;
}

function normalize(value: string | undefined): string {
  return (value ?? '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function descriptors(element: DOMElement): string[] {
  return [element.label, element.ariaLabel, element.groupLabel, element.name, element.htmlId, element.title, element.placeholder, element.autocomplete]
    .filter((value): value is string => Boolean(value?.trim()));
}

function canonicalFieldName(snapshot: DOMSnapshot, requested: string): string | null {
  const wanted = normalize(requested);
  if (!wanted) return null;
  const candidates = snapshot.elements
    .map((element) => ({ element, labels: descriptors(element) }))
    .filter(({ labels }) => labels.length > 0);
  const exact = candidates.find(({ labels }) => labels.some((label) => normalize(label) === wanted));
  if (exact) return exact.labels[0];
  const partial = candidates.filter(({ labels }) => labels.some((label) => {
    const candidate = normalize(label);
    return candidate.includes(wanted) || wanted.includes(candidate);
  }));
  return partial.length === 1 ? partial[0].labels[0] : null;
}

function sameField(left: string, right: string): boolean {
  const a = normalize(left);
  const b = normalize(right);
  return Boolean(a && b && (a === b || a.includes(b) || b.includes(a)));
}

/**
 * Reconciles untrusted SLM output with exact values that can be proven from the
 * instruction and with field identities that exist in the live DOM. The SLM is
 * still called first and performs semantic classification/refinement; this
 * layer prevents small-model phrasing errors from becoming literal form data.
 */
export function reconcileTaskIntent(
  goal: string,
  snapshot: DOMSnapshot,
  modelIntent: PromptTaskIntent,
): PromptTaskIntent {
  const deterministic = derivePromptTaskContext(goal, snapshot);

  // Exact form/email facts that are directly recoverable from the instruction
  // take precedence over a conflicting classification from the small model.
  if (deterministic.kind === 'EMAIL') {
    if (modelIntent.kind !== 'EMAIL') return deterministic;
    const goalText = normalize(goal);
    const explicitSubject = deterministic.subject && goalText.includes(normalize(deterministic.subject));
    const explicitMessage = deterministic.message && goalText.includes(normalize(deterministic.message));
    return {
      ...modelIntent,
      kind: 'EMAIL',
      recipients: deterministic.recipients,
      subject: explicitSubject ? deterministic.subject : (modelIntent.subject || deterministic.subject),
      message: explicitMessage ? deterministic.message : (modelIntent.message || deterministic.message),
      fields: [],
      submit: deterministic.submit,
    };
  }
  if (deterministic.kind === 'BLOCKED' && modelIntent.kind === 'BLOCKED') return deterministic;
  if (deterministic.kind !== 'FORM' && modelIntent.kind !== 'FORM') return modelIntent;

  const verifiedFields = deterministic.kind === 'FORM' ? deterministic.fields : [];
  const fields: PromptTaskIntent['fields'] = [];
  const seen = new Set<string>();

  if (modelIntent.kind === 'FORM') {
    for (const entry of modelIntent.fields) {
      const canonical = canonicalFieldName(snapshot, entry.field);
      if (!canonical) continue;
      const verified = verifiedFields.find((candidate) => sameField(candidate.field, canonical));
      const key = normalize(canonical);
      if (seen.has(key)) continue;
      seen.add(key);
      fields.push({ field: canonical, value: verified?.value ?? entry.value });
    }
  }

  // If the SLM omitted an exact, safe mapping that was directly present in the
  // instruction, add it after model refinement rather than silently losing it.
  for (const entry of verifiedFields) {
    const canonical = canonicalFieldName(snapshot, entry.field) ?? entry.field;
    const key = normalize(canonical);
    if (seen.has(key)) continue;
    seen.add(key);
    fields.push({ field: canonical, value: entry.value });
  }

  return {
    kind: 'FORM',
    recipients: '',
    subject: '',
    message: '',
    fields,
    submit: deterministic.kind === 'FORM' ? deterministic.submit : modelIntent.submit,
    reason: modelIntent.reason || (deterministic.kind === 'FORM' ? deterministic.reason : 'SLM-refined form task.'),
  };
}

export async function analyzePromptTask(
  goal: string,
  controller: Pick<ExtensionController, 'extractDOMSnapshot'>,
  model: TaskIntentModel = getLocalModelManager(),
): Promise<PromptTaskAnalysis> {
  const snapshot = await controller.extractDOMSnapshot();
  const baseRequest: InferenceRequestInput = {
    requestId: createRequestId(),
    goal: goal.trim(),
    snapshot,
    responseKind: 'task_intent',
  };
  const inferencePrompt = buildTaskIntentPrompt(baseRequest);
  const request: InferenceRequestInput = { ...baseRequest, prompt: inferencePrompt };
  const domContext = domSnapshotToContext(snapshot);

  let source: PromptTaskAnalysis['source'] = 'slm';
  let intent: PromptTaskIntent;
  let fallbackReason = '';
  try {
    const modelIntent = await model.inferTaskIntent(request);
    intent = guardPromptTaskIntent(goal, reconcileTaskIntent(goal, snapshot, modelIntent));
  } catch (error) {
    // The SLM is the primary refiner. A strictly local deterministic fallback
    // keeps safe exact-value tasks usable if WebGPU/model inference is
    // temporarily unavailable, and its use is made explicit in the UI.
    source = 'deterministic-fallback';
    fallbackReason = error instanceof Error ? error.message : String(error);
    intent = guardPromptTaskIntent(goal, derivePromptTaskContext(goal, snapshot));
  }

  const prompt = [
    'SLM TASK REFINEMENT',
    `Source: ${source}`,
    source === 'deterministic-fallback' ? `SLM failure: ${fallbackReason}` : 'The local SLM refined the instruction against the live semantic DOM.',
    '',
    'Prompt sent to the local SLM:',
    inferencePrompt,
    '',
    'Validated structured context used for execution:',
    JSON.stringify(intent, null, 2),
  ].join('\n');

  return { intent, prompt, request, domContext, source };
}
