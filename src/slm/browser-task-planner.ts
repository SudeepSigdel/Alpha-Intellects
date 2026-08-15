import type { BrowserTaskPlan, GeneratedFieldContent, TaskPlanStep } from '../contracts/browser-task-plan-schema';
import type { DOMElement, DOMSnapshot } from '../contracts/dom-schema';
import type { InferenceRequestInput } from '../contracts/message-schema';
import { detectPageCapabilities, elementDescriptor, type PageCapabilities } from '../contracts/page-capability-schema';
import { getLocalModelManager } from '../model/local-model-manager';
import { buildBrowserTaskPlanPrompt, buildGeneratedFieldContentPrompt, formatPageCapabilities } from '../model/browser-task-plan-prompt';
import { derivePromptTaskContext } from './prompt-task-context';

export interface BrowserTaskModel {
  inferTaskPlan(request: InferenceRequestInput): Promise<BrowserTaskPlan>;
  generateFieldContent(request: InferenceRequestInput): Promise<GeneratedFieldContent>;
}

export interface TaskPlanAttemptDiagnostic {
  attempt: 'initial-slm' | 'slm-repair' | 'deterministic-recovery';
  outcome: 'accepted' | 'rejected' | 'error';
  pageMode?: PageCapabilities['mode'];
  stepCount?: number;
  commit?: BrowserTaskPlan['commit'];
  errors: string[];
}

export interface BrowserTaskAnalysis {
  plan: BrowserTaskPlan;
  capabilities: PageCapabilities;
  snapshot: DOMSnapshot;
  source: 'slm' | 'slm-repair' | 'deterministic-fallback';
  rawPrompt: string;
  repairPrompt?: string;
  summary: string;
  attempts: TaskPlanAttemptDiagnostic[];
}

export type TaskPlanAnalysisEventStage =
  | 'INITIAL_PLAN_REQUESTED'
  | 'INITIAL_PLAN_RECEIVED'
  | 'INITIAL_PLAN_ERROR'
  | 'REPAIR_PLAN_REQUESTED'
  | 'REPAIR_PLAN_RECEIVED'
  | 'REPAIR_PLAN_ERROR'
  | 'RECOVERY_PLAN_CREATED'
  | 'RECOVERY_PLAN_VALIDATED'
  | 'RECOVERY_PLAN_REJECTED';

export interface TaskPlanAnalysisEvent {
  stage: TaskPlanAnalysisEventStage;
  requestId?: string;
  pageMode: PageCapabilities['mode'];
  stepCount?: number;
  commit?: BrowserTaskPlan['commit'];
  error?: unknown;
}

export interface AnalyzeBrowserTaskOptions {
  onEvent?: (event: TaskPlanAnalysisEvent) => void;
}

function emitTaskPlanAnalysisEvent(options: AnalyzeBrowserTaskOptions, event: TaskPlanAnalysisEvent): void {
  try { options.onEvent?.(event); } catch { /* Tracing cannot affect planning. */ }
}

export interface PlanCompatibilityResult {
  valid: boolean;
  plan: BrowserTaskPlan;
  errors: string[];
}

function requestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}`;
}

function normalize(value: string | undefined): string {
  return (value ?? '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function explicitCommit(goal: string, mode: PageCapabilities['mode']): BrowserTaskPlan['commit'] {
  if (/\b(?:do not|don['’]t|without|not)\s+(?:send|submit|save|continue|confirm|register|finish)\b/i.test(goal)) return 'NONE';
  if (!/\b(?:send|submit|save|continue|confirm|register|finish|deliver)\b/i.test(goal)) return 'NONE';
  return mode === 'MAIL_COMPOSER' ? 'SEND' : mode === 'CONTACT_FORM' || mode === 'GENERAL_FORM' ? 'SUBMIT' : 'NONE';
}

function fieldCandidates(snapshot: DOMSnapshot): DOMElement[] {
  const ids = new Set(detectPageCapabilities(snapshot).editableFields.map((field) => field.id));
  return snapshot.elements.filter((element) => ids.has(element.id));
}

function fieldIdentityMatches(element: DOMElement, requested: string): boolean {
  const wanted = normalize(requested);
  return [elementDescriptor(element), element.id, element.htmlId]
    .filter(Boolean)
    .some((value) => normalize(value as string) === wanted);
}

function resolveField(snapshot: DOMSnapshot, requested: string): DOMElement | null {
  const wanted = normalize(requested);
  const candidates = fieldCandidates(snapshot);
  const exact = candidates.filter((element) => fieldIdentityMatches(element, wanted));
  if (exact.length === 1) return exact[0];
  const partial = candidates.filter((element) => {
    const candidate = normalize([elementDescriptor(element), element.id, element.htmlId].filter(Boolean).join(' '));
    return candidate.includes(wanted) || wanted.includes(candidate);
  });
  return partial.length === 1 ? partial[0] : null;
}

function canonicalMailField(requested: string): string | null {
  const value = normalize(requested);
  if (/^(?:to|recipient|recipients|to recipients|send to)$/.test(value)) return 'To recipients';
  if (/^(?:subject|email subject|mail subject)$/.test(value)) return 'Subject';
  if (/^(?:message|message body|body|email body|mail body|content)$/.test(value)) return 'Message Body';
  return null;
}

function canonicalizeStep(step: TaskPlanStep, element: DOMElement): TaskPlanStep {
  const targetField = elementDescriptor(element);
  if (step.operation === 'SET_CHECKED') return { ...step, targetField };
  if (step.operation === 'GENERATE_AND_TYPE') return { ...step, targetField };
  return { ...step, targetField };
}

function isSensitiveField(element: DOMElement): boolean {
  const description = normalize([element.type, elementDescriptor(element), element.autocomplete].filter(Boolean).join(' '));
  return /\b(?:password|passcode|pin|otp|one time|credit card|debit card|bank|routing|ssn|social security|passport|license|secret|token|api key|file upload|attachment)\b/.test(description);
}

function exactEmailFieldInstruction(goal: string): boolean {
  return /\b(?:put|fill|enter|type|set)\b[^\n]{0,120}\b(?:email field|email input|field email)\b/i.test(goal)
    || /\bemail\s*(?:field)?\s*(?:=|:|with|to)\s*[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@/i.test(goal);
}

function compatiblePlannedStep(actual: TaskPlanStep, expected: TaskPlanStep): boolean {
  if (normalize(actual.targetField) !== normalize(expected.targetField)) return false;
  if (expected.operation === 'GENERATE_AND_TYPE') return actual.operation === 'GENERATE_AND_TYPE';
  if (expected.operation === 'SELECT') return actual.operation === 'SELECT';
  if (expected.operation === 'SET_CHECKED') return actual.operation === 'SET_CHECKED';
  return actual.operation === 'TYPE_EXACT';
}

function requestedWorkCoverageErrors(
  goal: string,
  snapshot: DOMSnapshot,
  capabilities: PageCapabilities,
  plannedSteps: readonly TaskPlanStep[],
): string[] {
  const expected = createDeterministicFallbackPlan(goal, snapshot, capabilities).steps;
  const errors: string[] = [];
  for (const expectedStep of expected) {
    if (plannedSteps.some((actual) => compatiblePlannedStep(actual, expectedStep))) continue;
    const operation = expectedStep.operation === 'GENERATE_AND_TYPE'
      ? 'generated-content work'
      : expectedStep.operation === 'TYPE_EXACT'
        ? 'exact-value work'
        : expectedStep.operation === 'SELECT'
          ? 'selection work'
          : 'checkbox work';
    errors.push(`The plan omitted requested ${operation} for visible field "${expectedStep.targetField}".`);
  }
  return errors;
}

export function validateTaskPlanCompatibility(
  goal: string,
  snapshot: DOMSnapshot,
  capabilities: PageCapabilities,
  input: BrowserTaskPlan,
): PlanCompatibilityResult {
  const errors: string[] = [];
  if (input.pageMode !== capabilities.mode) errors.push(`pageMode must be ${capabilities.mode}, not ${input.pageMode}.`);
  if (input.commit === 'SEND' && capabilities.mode !== 'MAIL_COMPOSER') errors.push('SEND is only valid on a mail composer.');
  if (input.commit === 'SUBMIT' && !['CONTACT_FORM', 'GENERAL_FORM'].includes(capabilities.mode)) errors.push('SUBMIT is only valid on a form.');

  const authorizedCommit = explicitCommit(goal, capabilities.mode);
  if (input.commit !== 'NONE' && input.commit !== authorizedCommit) errors.push('The plan invented or mismatched commit authorization.');
  if (/\b(?:submitted|sent|filled|typed|completed|executed|finished|done)\b/i.test(input.reason)) {
    errors.push('The plan reason claims that browser work already completed before execution.');
  }

  const steps: TaskPlanStep[] = [];
  const seen = new Set<string>();
  for (const step of input.steps) {
    const mailField = capabilities.mode === 'MAIL_COMPOSER' ? canonicalMailField(step.targetField) : null;
    if (mailField) {
      const key = normalize(mailField);
      if (!seen.has(key)) {
        seen.add(key);
        steps.push(step.operation === 'SET_CHECKED' ? { ...step, targetField: mailField } : { ...step, targetField: mailField });
      }
      continue;
    }
    const element = resolveField(snapshot, step.targetField);
    if (!element) {
      errors.push(`Field "${step.targetField}" does not resolve to one visible editable control.`);
      continue;
    }
    if (isSensitiveField(element)) {
      errors.push(`Field "${elementDescriptor(element)}" is sensitive and cannot be automated.`);
      continue;
    }
    const field = normalize(elementDescriptor(element));
    if (seen.has(field)) continue;
    seen.add(field);

    if (step.operation === 'GENERATE_AND_TYPE' && !step.instruction.trim()) {
      errors.push(`Generated-content instruction for "${elementDescriptor(element)}" is empty.`);
      continue;
    }
    if (step.operation === 'TYPE_EXACT' && !step.value.trim()) {
      errors.push(`Exact value for "${elementDescriptor(element)}" is empty.`);
      continue;
    }
    if (capabilities.mode === 'CONTACT_FORM' && /^(?:email|your email|email address)$/.test(field)) {
      const mentionedAddress = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(step.operation === 'GENERATE_AND_TYPE' ? step.instruction : 'value' in step ? step.value : '');
      if (mentionedAddress && !exactEmailFieldInstruction(goal)) {
        errors.push('A recipient address cannot be inserted into a contact form sender Email field without an explicit field instruction.');
        continue;
      }
    }
    steps.push(canonicalizeStep(step, element));
  }

  errors.push(...requestedWorkCoverageErrors(goal, snapshot, capabilities, steps));

  return {
    valid: errors.length === 0,
    errors,
    plan: {
      ...input,
      pageMode: capabilities.mode,
      steps,
      commit: authorizedCommit,
    },
  };
}

function generatedFieldFromGoal(goal: string, snapshot: DOMSnapshot): DOMElement | null {
  const candidates = fieldCandidates(snapshot).filter((element) => {
    const label = normalize(elementDescriptor(element));
    return /\b(?:message|body|content|comment|note|description|summary|bio|answer|cover letter)\b/.test(label);
  });
  const explicitlyMentioned = candidates.filter((element) => normalize(goal).includes(normalize(elementDescriptor(element))));
  if (explicitlyMentioned.length === 1) return explicitlyMentioned[0];
  if (!candidates.length) return null;
  if (/\b(?:write|create|generate|draft|compose|make|improve|send|contact|reach out|reply|respond|tell|ask|inform|invite|message|email|note|letter|request)\b/i.test(goal)) {
    return candidates.length === 1 ? candidates[0] : null;
  }
  return candidates.length === 1 ? candidates[0] : null;
}

export function createDeterministicFallbackPlan(
  goal: string,
  snapshot: DOMSnapshot,
  capabilities: PageCapabilities = detectPageCapabilities(snapshot),
): BrowserTaskPlan {
  const steps: TaskPlanStep[] = [];
  const generatedTarget = generatedFieldFromGoal(goal, snapshot);
  if (generatedTarget) {
    steps.push({ operation: 'GENERATE_AND_TYPE', targetField: elementDescriptor(generatedTarget), instruction: goal.trim() });
  }

  const explicitEmailAddress = goal.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/i)?.[0];
  if (capabilities.mode === 'CONTACT_FORM' && explicitEmailAddress && exactEmailFieldInstruction(goal)) {
    const emailElement = fieldCandidates(snapshot).find((element) => /^(?:email|your email|email address)$/.test(normalize(elementDescriptor(element))));
    if (emailElement) steps.push({ operation: 'TYPE_EXACT', targetField: elementDescriptor(emailElement), value: explicitEmailAddress });
  }

  const context = derivePromptTaskContext(goal, snapshot);
  if (capabilities.mode === 'MAIL_COMPOSER' && context.kind === 'EMAIL') {
    steps.push(
      { operation: 'TYPE_EXACT', targetField: 'To recipients', value: context.recipients },
      { operation: 'TYPE_EXACT', targetField: 'Subject', value: context.subject },
      { operation: 'TYPE_EXACT', targetField: 'Message Body', value: context.message },
    );
  }
  if (context.kind === 'FORM') {
    for (const field of context.fields) {
      const element = resolveField(snapshot, field.field);
      if (!element || isSensitiveField(element)) continue;
      const label = normalize(elementDescriptor(element));
      if (capabilities.mode === 'CONTACT_FORM' && /^(?:email|your email|email address)$/.test(label)
        && /@/.test(field.value) && !exactEmailFieldInstruction(goal)) continue;
      if (steps.some((step) => normalize(step.targetField) === label)) continue;
      const type = element.type ?? element.role;
      if (type === 'checkbox') steps.push({ operation: 'SET_CHECKED', targetField: elementDescriptor(element), checked: /^(?:true|yes|on|checked|1)$/i.test(field.value) });
      else if (element.tag === 'select' || element.role === 'listbox') steps.push({ operation: 'SELECT', targetField: elementDescriptor(element), value: field.value });
      else steps.push({ operation: 'TYPE_EXACT', targetField: elementDescriptor(element), value: field.value });
    }
  }

  return {
    pageMode: capabilities.mode,
    steps,
    commit: explicitCommit(goal, capabilities.mode),
    unresolved: [],
    reason: steps.length ? 'Recovered safe DOM-grounded field work from the instruction.' : 'No safe executable field work could be recovered.',
  };
}

function repairInstructions(capabilities: PageCapabilities, errors: readonly string[]): string {
  return [
    'Your previous plan is incompatible with the current page.',
    ...errors.map((error) => `- ${error}`),
    `- Use pageMode ${capabilities.mode}.`,
    '- Preserve valid requested field work even if unrelated required fields are missing.',
    '- Do not return an empty steps array when the instruction requests work on a visible field.',
    '- The reason text must describe the proposed plan; it must not claim that work was already completed.',
    capabilities.mode === 'CONTACT_FORM' ? '- Treat Email as sender/reply-to, not recipient. Use SUBMIT rather than SEND.' : '',
    '- Use GENERATE_AND_TYPE for requested writing instead of placing instructions into TYPE_EXACT.',
  ].filter(Boolean).join('\n');
}

function planDiagnostic(
  attempt: TaskPlanAttemptDiagnostic['attempt'],
  outcome: TaskPlanAttemptDiagnostic['outcome'],
  plan: BrowserTaskPlan | undefined,
  errors: readonly string[] = [],
): TaskPlanAttemptDiagnostic {
  return {
    attempt,
    outcome,
    ...(plan ? { pageMode: plan.pageMode, stepCount: plan.steps.length, commit: plan.commit } : {}),
    errors: [...errors],
  };
}

function validateRecoveredPlan(
  goal: string,
  snapshot: DOMSnapshot,
  capabilities: PageCapabilities,
  fallback: BrowserTaskPlan,
): PlanCompatibilityResult {
  const result = validateTaskPlanCompatibility(goal, snapshot, capabilities, fallback);
  const errors = [...result.errors];
  if (capabilities.mode !== 'GENERAL_PAGE' && result.plan.steps.length === 0) {
    errors.push('The deterministic recovery plan contains no executable field steps.');
  }
  return { ...result, valid: errors.length === 0, errors };
}

function mergeRecoverySteps(primary: readonly TaskPlanStep[], secondary: readonly TaskPlanStep[]): TaskPlanStep[] {
  const merged: TaskPlanStep[] = [...primary];
  const seen = new Set(merged.map((step) => normalize(step.targetField)));
  for (const step of secondary) {
    const target = normalize(step.targetField);
    if (!target || seen.has(target)) continue;
    merged.push(step);
    seen.add(target);
  }
  return merged;
}

function createMergedRecoveryPlan(
  goal: string,
  snapshot: DOMSnapshot,
  capabilities: PageCapabilities,
  safePlans: readonly BrowserTaskPlan[],
): BrowserTaskPlan {
  const fallback = createDeterministicFallbackPlan(goal, snapshot, capabilities);
  const safeSteps = mergeRecoverySteps(
    fallback.steps,
    safePlans.flatMap((plan) => plan.steps),
  );
  return {
    ...fallback,
    steps: safeSteps,
    reason: safeSteps.length > fallback.steps.length
      ? `${fallback.reason} Preserved safe steps from the incompatible SLM plan.`
      : fallback.reason,
  };
}

export function deterministicRecoveryIsExecutable(analysis: BrowserTaskAnalysis): boolean {
  if (analysis.source !== 'deterministic-fallback') return true;
  return analysis.attempts.some((attempt) => attempt.attempt === 'deterministic-recovery' && attempt.outcome === 'accepted');
}

export async function analyzeBrowserTask(
  goal: string,
  snapshot: DOMSnapshot,
  model: BrowserTaskModel = getLocalModelManager(),
  options: AnalyzeBrowserTaskOptions = {},
): Promise<BrowserTaskAnalysis> {
  const capabilities = detectPageCapabilities(snapshot);
  const base: InferenceRequestInput = { requestId: requestId('task-plan'), goal: goal.trim(), snapshot, responseKind: 'task_plan' };
  const rawPrompt = buildBrowserTaskPlanPrompt(base, capabilities);
  const attempts: TaskPlanAttemptDiagnostic[] = [];
  const deterministicContext = derivePromptTaskContext(goal, snapshot);
  let first: BrowserTaskPlan;
  emitTaskPlanAnalysisEvent(options, { stage: 'INITIAL_PLAN_REQUESTED', requestId: base.requestId, pageMode: capabilities.mode });
  if (capabilities.mode === 'MAIL_COMPOSER' && deterministicContext.kind === 'EMAIL') {
    const fallback = createDeterministicFallbackPlan(goal, snapshot, capabilities);
    emitTaskPlanAnalysisEvent(options, { stage: 'RECOVERY_PLAN_CREATED', pageMode: fallback.pageMode, stepCount: fallback.steps.length, commit: fallback.commit });
    const fallbackValidation = validateRecoveredPlan(goal, snapshot, capabilities, fallback);
    emitTaskPlanAnalysisEvent(options, { stage: fallbackValidation.valid ? 'RECOVERY_PLAN_VALIDATED' : 'RECOVERY_PLAN_REJECTED', pageMode: fallbackValidation.plan.pageMode, stepCount: fallbackValidation.plan.steps.length, commit: fallbackValidation.plan.commit });
    attempts.push(planDiagnostic(
      'deterministic-recovery',
      fallbackValidation.valid ? 'accepted' : 'rejected',
      fallbackValidation.plan,
      fallbackValidation.errors,
    ));
    if (fallbackValidation.valid) {
      return {
        plan: fallbackValidation.plan,
        capabilities,
        snapshot,
        source: 'deterministic-fallback',
        rawPrompt,
        summary: 'The mail composer task was resolved deterministically from the prompt, bypassing model inference.',
        attempts,
      };
    }
  }
  try {
    first = await model.inferTaskPlan({ ...base, prompt: rawPrompt });
    emitTaskPlanAnalysisEvent(options, { stage: 'INITIAL_PLAN_RECEIVED', requestId: base.requestId, pageMode: first.pageMode, stepCount: first.steps.length, commit: first.commit });
  } catch (error) {
    emitTaskPlanAnalysisEvent(options, { stage: 'INITIAL_PLAN_ERROR', requestId: base.requestId, pageMode: capabilities.mode, error });
    const message = error instanceof Error ? error.message : String(error);
    attempts.push(planDiagnostic('initial-slm', 'error', undefined, [message]));
    const fallback = createDeterministicFallbackPlan(goal, snapshot, capabilities);
    emitTaskPlanAnalysisEvent(options, { stage: 'RECOVERY_PLAN_CREATED', pageMode: fallback.pageMode, stepCount: fallback.steps.length, commit: fallback.commit });
    const fallbackValidation = validateRecoveredPlan(goal, snapshot, capabilities, fallback);
    emitTaskPlanAnalysisEvent(options, { stage: fallbackValidation.valid ? 'RECOVERY_PLAN_VALIDATED' : 'RECOVERY_PLAN_REJECTED', pageMode: fallbackValidation.plan.pageMode, stepCount: fallbackValidation.plan.steps.length, commit: fallbackValidation.plan.commit });
    attempts.push(planDiagnostic(
      'deterministic-recovery',
      fallbackValidation.valid ? 'accepted' : 'rejected',
      fallbackValidation.plan,
      fallbackValidation.errors,
    ));
    return {
      plan: fallbackValidation.plan,
      capabilities,
      snapshot,
      source: 'deterministic-fallback',
      rawPrompt,
      summary: fallbackValidation.valid
        ? `The initial SLM plan failed. A safe DOM-grounded recovery plan was validated: ${message}`
        : `Planning and deterministic recovery failed: ${[message, ...fallbackValidation.errors].join(' ')}`,
      attempts,
    };
  }

  const validated = validateTaskPlanCompatibility(goal, snapshot, capabilities, first);
  attempts.push(planDiagnostic('initial-slm', validated.valid ? 'accepted' : 'rejected', validated.plan, validated.errors));
  if (validated.valid) {
    return { plan: validated.plan, capabilities, snapshot, source: 'slm', rawPrompt, summary: first.reason, attempts };
  }

  const repair = repairInstructions(capabilities, validated.errors);
  const repairRequestId = requestId('task-plan-repair');
  const repairPrompt = buildBrowserTaskPlanPrompt({ ...base, requestId: repairRequestId }, capabilities, repair);
  let repairFailure: string;
  let repairedValidation: PlanCompatibilityResult | undefined;
  emitTaskPlanAnalysisEvent(options, { stage: 'REPAIR_PLAN_REQUESTED', requestId: repairRequestId, pageMode: capabilities.mode });
  try {
    const repaired = await model.inferTaskPlan({ ...base, requestId: repairRequestId, prompt: repairPrompt });
    emitTaskPlanAnalysisEvent(options, { stage: 'REPAIR_PLAN_RECEIVED', requestId: repairRequestId, pageMode: repaired.pageMode, stepCount: repaired.steps.length, commit: repaired.commit });
    repairedValidation = validateTaskPlanCompatibility(goal, snapshot, capabilities, repaired);
    attempts.push(planDiagnostic('slm-repair', repairedValidation.valid ? 'accepted' : 'rejected', repairedValidation.plan, repairedValidation.errors));
    if (repairedValidation.valid) {
      return { plan: repairedValidation.plan, capabilities, snapshot, source: 'slm-repair', rawPrompt, repairPrompt, summary: repaired.reason, attempts };
    }
    repairFailure = repairedValidation.errors.join(' ');
  } catch (error) {
    emitTaskPlanAnalysisEvent(options, { stage: 'REPAIR_PLAN_ERROR', requestId: repairRequestId, pageMode: capabilities.mode, error });
    repairFailure = error instanceof Error ? error.message : String(error);
    attempts.push(planDiagnostic('slm-repair', 'error', undefined, [repairFailure]));
  }

  const fallback = createMergedRecoveryPlan(goal, snapshot, capabilities, [validated.plan, ...(repairedValidation ? [repairedValidation.plan] : [])]);
  emitTaskPlanAnalysisEvent(options, { stage: 'RECOVERY_PLAN_CREATED', pageMode: fallback.pageMode, stepCount: fallback.steps.length, commit: fallback.commit });
  const fallbackValidation = validateRecoveredPlan(goal, snapshot, capabilities, fallback);
  emitTaskPlanAnalysisEvent(options, { stage: fallbackValidation.valid ? 'RECOVERY_PLAN_VALIDATED' : 'RECOVERY_PLAN_REJECTED', pageMode: fallbackValidation.plan.pageMode, stepCount: fallbackValidation.plan.steps.length, commit: fallbackValidation.plan.commit });
  attempts.push(planDiagnostic(
    'deterministic-recovery',
    fallbackValidation.valid ? 'accepted' : 'rejected',
    fallbackValidation.plan,
    fallbackValidation.errors,
  ));
  return {
    plan: fallbackValidation.plan,
    capabilities,
    snapshot,
    source: 'deterministic-fallback',
    rawPrompt,
    repairPrompt,
    summary: fallbackValidation.valid
      ? `Both SLM planning attempts were incompatible. A safe DOM-grounded recovery plan was validated. Initial: ${validated.errors.join(' ')} Repair: ${repairFailure}`
      : `The SLM plan was incompatible and deterministic recovery was unsafe. Initial: ${validated.errors.join(' ')} Repair: ${repairFailure} Recovery: ${fallbackValidation.errors.join(' ')}`,
    attempts,
  };
}

export interface GeneratedTextValidationContext {
  instruction?: string;
  targetField?: string;
  maxLength?: number;
}

function looksLikeSubstantiveWritingTask(context: GeneratedTextValidationContext): boolean {
  const description = normalize([context.targetField, context.instruction].filter(Boolean).join(' '));
  return /\b(?:message|body|email|mail|letter|invitation|invite|request|proposal|workshop|application|cover letter|description|summary|professional|detailed)\b/.test(description);
}

function generatedContentStyleHint(context: GeneratedTextValidationContext): string {
  const description = normalize([context.targetField, context.instruction].filter(Boolean).join(' '));
  if (!looksLikeSubstantiveWritingTask(context)) return '';
  if (/\b(?:formal|professional)\b/.test(description) && /\b(?:absence|excuse|college|school|class|tomorrow|reason|not going|won't be|cannot attend|can't attend)\b/.test(description)) {
    return 'Write a polished formal absence note or excuse in first-person prose. Turn the rough request into the final message itself, keep it concise, and do not repeat the instruction sentence.';
  }
  if (/\b(?:short|brief|concise|succinct|one sentence|one-line|one line|quick reply|quick response|short note)\b/.test(description)) {
    return 'The user asked for a concise reply. Write a short but complete response with at least one full sentence, and do not leave the text as a greeting or fragment.';
  }
  return 'For prose fields such as messages, email bodies, invitations, requests, proposals, letters, summaries, and descriptions, write a complete standalone draft. Prefer at least two full sentences, and do not stop at a greeting, fragment, or outline.';
}

function echoesInstruction(value: string, instruction: string): boolean {
  const output = normalize(value);
  const source = normalize(instruction);
  if (!output || !source) return false;
  if (output === source || output.includes(source) || source.includes(output)) return true;

  const outputTokens = new Set(output.split(' ').filter(Boolean));
  const sourceTokens = source.split(' ').filter(Boolean);
  if (sourceTokens.length < 6) return false;

  const overlap = sourceTokens.filter((token, index) => outputTokens.has(token) && sourceTokens.indexOf(token) === index).length;
  const coverage = overlap / sourceTokens.length;
  return coverage >= 0.75 && outputTokens.size <= sourceTokens.length + 4;
}

function generatedContentRepairGuidance(error: string): string {
  const normalizedError = normalize(error);
  if (normalizedError.includes('echo') || normalizedError.includes('repeat') || normalizedError.includes('rewrite')) {
    return 'Rewrite the instruction into final field text instead of echoing it. Produce the message itself, not a paraphrase of the request, and keep the tone formal and complete.';
  }
  if (normalizedError.includes('too short')) {
    return 'Expand the draft into a complete standalone response with at least two full sentences and enough detail to include the purpose and a clear next step. Do not return a fragment or greeting.';
  }
  if (normalizedError.includes('only a greeting')) {
    return 'Write a full message, not just a greeting. Include the purpose and a complete closing.';
  }
  if (normalizedError.includes('unresolved placeholder')) {
    return 'Replace every placeholder with natural final text. Do not leave any bracketed or templated values in the output.';
  }
  if (normalizedError.includes('prompt residue')) {
    return 'Remove any instructions, field names, or schema residue. Output only the final field text.';
  }
  if (normalizedError.includes('serialized json')) {
    return 'Return plain final text only. Do not wrap it in JSON or any other serialization.';
  }
  if (normalizedError.includes('empty')) {
    return 'Return non-empty final field text only.';
  }
  return error;
}

function compactPreview(value: string, max = 120): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

function summarizeGeneratedContentPrompt(prompt: string): string {
  const lines = prompt.split('\n').map((line) => line.trim());
  const picked = lines.filter((line) => line.startsWith('Page or audience context:')
    || line.startsWith('Target field:')
    || line.startsWith('Writing task:')
    || line.startsWith('Repair requirement:'));
  return compactPreview(picked.length ? picked.join(' | ') : prompt, 180);
}

function deterministicEmailGeneratedContent(
  goal: string,
  snapshot: DOMSnapshot,
  step: Extract<TaskPlanStep, { operation: 'GENERATE_AND_TYPE' }>,
): string | null {
  const context = derivePromptTaskContext(goal, snapshot);
  if (context.kind !== 'EMAIL') return null;
  const target = normalize(step.targetField);
  if (/^(?:to recipients|recipient|recipients|send to)$/.test(target)) return context.recipients || null;
  if (/^(?:subject|email subject|mail subject)$/.test(target)) return context.subject || null;
  if (/^(?:message|message body|body|email body|mail body|content)$/.test(target)) return context.message || null;
  return null;
}

function containsUnresolvedPlaceholder(value: string): boolean {
  return /\[(?:name|recipient|company|organization|organisation|title|date|time|location|email|phone|your[^\]]*)\]/i.test(value)
    || /\{(?:name|recipient|company|organization|organisation|title|date|time|location|email|phone)[^}]*\}/i.test(value)
    || /<(?:name|recipient|company|organization|organisation|title|date|time|location|email|phone)[^>]*>/i.test(value)
    || /\b(?:TBD|TO BE DETERMINED|INSERT (?:NAME|DATE|DETAILS?) HERE)\b/i.test(value);
}

export function validateGeneratedText(
  text: string,
  contextOrMaxLength: GeneratedTextValidationContext | number | undefined = {},
): string | null {
  const context = typeof contextOrMaxLength === 'number'
    ? { maxLength: contextOrMaxLength }
    : contextOrMaxLength;
  const value = text.trim();
  if (!value) return 'Generated content is empty.';
  if (value.length > 8_000) return 'Generated content is too long.';
  if (typeof context.maxLength === 'number' && context.maxLength >= 0 && value.length > context.maxLength) {
    return `Generated content exceeds the field limit of ${context.maxLength} characters.`;
  }
  if (/\b(?:targetField|GENERATE_AND_TYPE|TYPE_EXACT|fill this field|task plan|pageMode)\b/i.test(value)) return 'Generated content contains planning or prompt residue.';
  if (/^\s*[{[].*[}\]]\s*$/s.test(value)) return 'Generated content contains serialized JSON instead of final text.';
  if (containsUnresolvedPlaceholder(value)) return 'Generated content contains an unresolved placeholder.';
  if (/^(?:hi|hello|dear|greetings?)\b[^.!?\n]{0,100}[,:]?$/i.test(value)) return 'Generated content is only a greeting and not a complete message.';
  if (typeof context.instruction === 'string' && context.instruction.trim() && echoesInstruction(value, context.instruction)) {
    return 'Generated content echoes the instruction instead of rewriting it into final text.';
  }

  if (looksLikeSubstantiveWritingTask(context)) {
    const words = value.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) ?? [];
    if (value.length < 60 || words.length < 10) {
      return 'Generated content is too short to satisfy the requested complete message.';
    }
  }
  return null;
}

export type GeneratedContentEventStage =
  | 'GENERATION_REQUESTED'
  | 'GENERATION_RECEIVED'
  | 'CONTENT_VALIDATED'
  | 'CONTENT_REJECTED'
  | 'REPAIR_REQUESTED'
  | 'REPAIR_RECEIVED'
  | 'REPAIR_VALIDATED'
  | 'REPAIR_REJECTED';

export interface GeneratedContentEvent {
  stage: GeneratedContentEventStage;
  targetField: string;
  generatedLength?: number;
  promptLength?: number;
  promptPreview?: string;
  outputPreview?: string;
  reason?: string;
}

export interface GeneratedContentOptions {
  onEvent?: (event: GeneratedContentEvent) => void;
}

function emitGeneratedContentEvent(options: GeneratedContentOptions, event: GeneratedContentEvent): void {
  try { options.onEvent?.(event); } catch { /* Tracing cannot affect generation. */ }
}

export async function generateTaskFieldContent(
  goal: string,
  snapshot: DOMSnapshot,
  step: Extract<TaskPlanStep, { operation: 'GENERATE_AND_TYPE' }>,
  model: BrowserTaskModel = getLocalModelManager(),
  options: GeneratedContentOptions = {},
): Promise<string> {
  const target = resolveField(snapshot, step.targetField);
  const maxLength = target?.maxLength;
  const lengthRule = typeof maxLength === 'number' ? ` Keep the final text within ${maxLength} characters.` : '';
  const validationContext = { instruction: step.instruction || goal, targetField: step.targetField, maxLength };
  const styleHint = generatedContentStyleHint(validationContext);
  const deterministicEmailContent = deterministicEmailGeneratedContent(goal, snapshot, step);
  if (deterministicEmailContent !== null) {
    emitGeneratedContentEvent(options, {
      stage: 'GENERATION_REQUESTED',
      targetField: step.targetField,
      promptLength: 0,
      promptPreview: 'Deterministic email draft derived from the instruction.',
    });
    emitGeneratedContentEvent(options, {
      stage: 'GENERATION_RECEIVED',
      targetField: step.targetField,
      generatedLength: deterministicEmailContent.length,
      outputPreview: compactPreview(deterministicEmailContent, 80),
    });
    const error = validateGeneratedText(deterministicEmailContent, validationContext);
    if (error) {
      emitGeneratedContentEvent(options, { stage: 'CONTENT_REJECTED', targetField: step.targetField, generatedLength: deterministicEmailContent.length, reason: error });
      throw new Error(`Generated field content failed validation: ${error}`);
    }
    emitGeneratedContentEvent(options, {
      stage: 'CONTENT_VALIDATED',
      targetField: step.targetField,
      generatedLength: deterministicEmailContent.trim().length,
    });
    return deterministicEmailContent.trim();
  }
  const prompt = buildGeneratedFieldContentPrompt({
    targetField: step.targetField,
    instruction: `${step.instruction || goal}${lengthRule}`,
    pageTitle: snapshot.title,
    styleHint,
  });
  const base: InferenceRequestInput = { requestId: requestId('field-content'), goal, snapshot, responseKind: 'generated_content', prompt };
  emitGeneratedContentEvent(options, {
    stage: 'GENERATION_REQUESTED',
    targetField: step.targetField,
    promptLength: prompt.length,
    promptPreview: summarizeGeneratedContentPrompt(prompt),
  });
  const first = await model.generateFieldContent(base);
  emitGeneratedContentEvent(options, {
    stage: 'GENERATION_RECEIVED',
    targetField: step.targetField,
    generatedLength: first.text.length,
    outputPreview: compactPreview(first.text, 80),
  });
  const error = validateGeneratedText(first.text, validationContext);
  if (!error) {
    emitGeneratedContentEvent(options, { stage: 'CONTENT_VALIDATED', targetField: step.targetField, generatedLength: first.text.trim().length });
    return first.text.trim();
  }
  emitGeneratedContentEvent(options, { stage: 'CONTENT_REJECTED', targetField: step.targetField, generatedLength: first.text.length, reason: error });

  const repairPrompt = buildGeneratedFieldContentPrompt({
    targetField: step.targetField,
    instruction: step.instruction || goal,
    pageTitle: snapshot.title,
    styleHint,
    repair: generatedContentRepairGuidance(error),
  });
  emitGeneratedContentEvent(options, {
    stage: 'REPAIR_REQUESTED',
    targetField: step.targetField,
    reason: error,
    promptLength: repairPrompt.length,
    promptPreview: summarizeGeneratedContentPrompt(repairPrompt),
  });
  const repaired = await model.generateFieldContent({ ...base, requestId: requestId('field-content-repair'), prompt: repairPrompt });
  emitGeneratedContentEvent(options, {
    stage: 'REPAIR_RECEIVED',
    targetField: step.targetField,
    generatedLength: repaired.text.length,
    outputPreview: compactPreview(repaired.text, 80),
  });
  const repairError = validateGeneratedText(repaired.text, validationContext);
  if (repairError) {
    emitGeneratedContentEvent(options, { stage: 'REPAIR_REJECTED', targetField: step.targetField, generatedLength: repaired.text.length, reason: repairError });
    throw new Error(`Generated field content failed validation after repair: ${repairError}`);
  }
  emitGeneratedContentEvent(options, { stage: 'REPAIR_VALIDATED', targetField: step.targetField, generatedLength: repaired.text.trim().length });
  return repaired.text.trim();
}

export function formatTaskPlanSummary(analysis: BrowserTaskAnalysis): string {
  const operations = analysis.plan.steps.map((step, index) => {
    const verb = step.operation === 'GENERATE_AND_TYPE' ? 'Generate text and fill' : step.operation === 'TYPE_EXACT' ? 'Fill' : step.operation === 'SELECT' ? 'Select' : 'Set checkbox';
    return `${index + 1}. ${verb} ${step.targetField}`;
  });
  if (analysis.plan.commit !== 'NONE') operations.push(`${operations.length + 1}. ${analysis.plan.commit === 'SEND' ? 'Send email' : 'Submit form'}`);
  const planningSource = analysis.source === 'slm'
    ? 'local SLM'
    : analysis.source === 'slm-repair'
      ? 'local SLM (repaired against live DOM)'
      : 'deterministic DOM recovery (the SLM plan was invalid; generated text still uses the local SLM)';
  const includesGeneratedContent = analysis.plan.steps.some((step) => step.operation === 'GENERATE_AND_TYPE');
  return [
    `Detected page: ${analysis.capabilities.mode.replaceAll('_', ' ').toLocaleLowerCase()}`,
    `Planning source: ${planningSource}`,
    includesGeneratedContent ? 'Generated-content source: local SLM with validation and one repair attempt' : '',
    'Requested operations:',
    operations.length ? operations.join('\n') : '- none',
    'Unresolved:',
    analysis.plan.unresolved.length ? analysis.plan.unresolved.map((issue) => `- ${issue.message}`).join('\n') : '- none',
    '',
    'Developer details:',
    formatPageCapabilities(analysis.capabilities),
  ].join('\n');
}
