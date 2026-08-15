import { useCallback, useEffect, useRef, useState } from 'react';

import type { ActionProposal } from '../contracts/action-schema';
import type { SuppliedFormField, AgentRunRequest } from '../contracts/form-task-schema';
import type { BrowserTaskPlan } from '../contracts/browser-task-plan-schema';
import type { ContentModeResult } from '../contracts/content-result-schema';
import { classifyPromptMode } from '../content/extraction-router';
import { buildContentModeResult } from '../content/content-display';
import { detectPageCapabilities } from '../contracts/page-capability-schema';
import { createAgentTrace, serializeAgentError, type AgentTrace } from '../logging/agent-trace';
import { createActionProposal } from '../model/action-contract';
import { getLocalModelManager, type LocalModelState } from '../model/local-model-manager';
import {
  analyzeBrowserTask, deterministicRecoveryIsExecutable, formatTaskPlanSummary, generateTaskFieldContent,
  type GeneratedContentEvent, type TaskPlanAnalysisEvent, type TaskPlanAttemptDiagnostic,
} from '../slm/browser-task-planner';
import { executeProposalSafely, type ProposalExecutionEvent } from '../slm/execution';
import {
  analyzeFormSubmissionReadiness,
  hasExplicitFormFields,
  isSuppliedFormFieldRetained,
  resolveExplicitSubmitAction,
  resolveNextSuppliedFormField,
  resolveSuppliedFormField,
} from '../slm/form-workflow';
import { inferPlannedAction } from '../slm/inference';
import { createDeterministicExecutionPlan, planActions } from '../slm/planner';
import { createDefaultContentUnderstandingOperations } from './content-understanding-controller';
import { prepareAgentTask } from './agent-preflight';

import type { ActionEntry } from './App';
import { ExtensionController } from './ExtensionController';

export type AgentFlowStage =
  | 'idle'
  | 'observing'
  | 'understanding'
  | 'planning'
  | 'proposing'
  | 'validating'
  | 'authorizing'
  | 'generating'
  | 'executing'
  | 'verifying'
  | 'committing'
  | 'reobserving'
  | 'completed'
  | 'partial'
  | 'blocked';

export interface AgentFlowState {
  stage: AgentFlowStage;
  label: string;
  detail: string;
}

const IDLE_FLOW: AgentFlowState = {
  stage: 'idle',
  label: 'Waiting for a task',
  detail: 'Prepare the local model, focus a webpage, and enter one complete instruction.',
};

const POST_ACTION_PAUSE_MS = 0;
const RETRY_PAUSE_MS = 0;

function currentTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

function formatProposal(proposal: ActionProposal): string {
  switch (proposal.type) {
    case 'CLICK': return `CLICK ${proposal.targetId}`;
    case 'TYPE': return `TYPE value into ${proposal.targetId}`;
    case 'SELECT': return `SELECT option in ${proposal.targetId}`;
    case 'SCROLL': return `SCROLL ${proposal.value}`;
    case 'NAVIGATE': return `NAVIGATE ${proposal.url}`;
  }
}

function normalizedFieldName(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function fieldIntent(field: string): 'recipient' | 'subject' | 'message' | 'other' {
  const value = normalizedFieldName(field);
  if (['to', 'recipient', 'recipients', 'to recipients', 'send to'].includes(value)) return 'recipient';
  if (['subject', 'email subject', 'mail subject'].includes(value)) return 'subject';
  if (['message', 'message body', 'body', 'email body', 'mail body', 'content'].includes(value)) return 'message';
  return 'other';
}

function actionFingerprint(proposal: ActionProposal): string {
  if (proposal.type === 'CLICK') return `CLICK:${proposal.targetId}`;
  if (proposal.type === 'TYPE' || proposal.type === 'SELECT') return `${proposal.type}:${proposal.targetId}:${proposal.value}`;
  if (proposal.type === 'NAVIGATE') return `NAVIGATE:${proposal.url}`;
  return `SCROLL:${proposal.value}`;
}

function canTrustExecutionResult(
  proposal: ActionProposal,
  resolutionValue: string,
  executionResult: unknown,
): executionResult is { success: true; value?: string } {
  if (proposal.type !== 'TYPE' && proposal.type !== 'SELECT') return false;
  if (!executionResult || typeof executionResult !== 'object') return false;
  const result = executionResult as { success?: unknown; value?: unknown };
  return result.success === true && typeof result.value === 'string' && result.value === resolutionValue;
}

function planDetails(analysis: Awaited<ReturnType<typeof analyzeBrowserTask>>): string {
  return [
    'PROMPT SENT TO LOCAL SLM',
    analysis.rawPrompt,
    analysis.repairPrompt ? `\nREPAIR PROMPT\n${analysis.repairPrompt}` : '',
    '\nSAFE ATTEMPT DIAGNOSTICS',
    JSON.stringify(analysis.attempts, null, 2),
    '\nVALIDATED EXECUTION PLAN',
    JSON.stringify(analysis.plan, null, 2),
  ].filter(Boolean).join('\n');
}

function tracePlanAttempt(trace: AgentTrace, attempt: TaskPlanAttemptDiagnostic): void {
  const phase = attempt.attempt === 'slm-repair'
    ? 'PLAN_REPAIR'
    : attempt.attempt === 'deterministic-recovery'
      ? 'PLAN_RECOVERY'
      : attempt.outcome === 'accepted' ? 'SLM_PLANNING' : 'PLAN_VALIDATION';
  const level = attempt.outcome === 'accepted' ? 'INFO' : attempt.outcome === 'rejected' ? 'WARN' : 'ERROR';
  trace.emit({
    level,
    phase,
    event: `${attempt.attempt.replaceAll('-', '_').toUpperCase()}_${attempt.outcome.toUpperCase()}`,
    message: attempt.errors.join(' ') || `${attempt.attempt} ${attempt.outcome}.`,
    pageMode: attempt.pageMode,
    details: {
      attempt: attempt.attempt,
      outcome: attempt.outcome,
      stepCount: attempt.stepCount ?? 0,
      commit: attempt.commit ?? null,
    },
  });
}

function traceTaskPlanAnalysisEvent(trace: AgentTrace, event: TaskPlanAnalysisEvent): void {
  const repair = event.stage.startsWith('REPAIR');
  const recovery = event.stage.startsWith('RECOVERY');
  const phase = repair ? 'PLAN_REPAIR' : recovery ? 'PLAN_RECOVERY' : 'SLM_PLANNING';
  const failed = event.stage.endsWith('ERROR') || event.stage.endsWith('REJECTED');
  const requested = event.stage.endsWith('REQUESTED') || event.stage.endsWith('CREATED');
  trace.emit({
    level: failed ? (event.stage.endsWith('ERROR') ? 'ERROR' : 'WARN') : requested ? 'DEBUG' : 'INFO',
    phase,
    event: event.stage,
    message: failed
      ? 'The planning stage did not produce an accepted plan.'
      : requested
        ? 'The planning stage started.'
        : 'The planning stage returned structured metadata.',
    requestId: event.requestId,
    pageMode: event.pageMode,
    details: { stepCount: event.stepCount ?? 0, commit: event.commit ?? null },
    error: event.error,
  });
}

function traceGeneratedContentEvent(trace: AgentTrace, event: GeneratedContentEvent): void {
  const rejected = event.stage === 'CONTENT_REJECTED' || event.stage === 'REPAIR_REJECTED';
  const promptText = event.promptPreview ?? undefined;
  const outputText = event.outputPreview ?? undefined;
  trace.emit({
    level: rejected ? (event.stage === 'REPAIR_REJECTED' ? 'ERROR' : 'WARN') : 'INFO',
    phase: 'CONTENT_GENERATION',
    event: event.stage,
    message: event.reason
      ?? (event.stage === 'GENERATION_REQUESTED' ? 'Prepared a local SLM input prompt for content generation.'
        : event.stage === 'GENERATION_RECEIVED' ? 'The local SLM returned candidate field content.'
          : event.stage === 'REPAIR_REQUESTED' ? 'Prepared a focused repair prompt for content generation.'
            : event.stage === 'REPAIR_RECEIVED' ? 'The local SLM returned repaired field content.'
              : `Generated-content stage ${event.stage.toLocaleLowerCase().replaceAll('_', ' ')}.`),
    targetLabel: event.targetField,
    ...(event.stage === 'REPAIR_REJECTED' ? { reasonCode: 'GENERATED_CONTENT_INVALID' } : {}),
    details: {
      ...(typeof event.generatedLength === 'number' ? { generatedLength: event.generatedLength } : {}),
      ...(typeof event.promptLength === 'number' ? { promptLength: event.promptLength } : {}),
      ...(promptText ? { promptPreview: promptText } : {}),
      ...(outputText ? { outputPreview: outputText } : {}),
    },
  });
}

function traceProposalExecution(trace: AgentTrace, event: ProposalExecutionEvent, targetLabel?: string): void {
  const phase = event.stage.startsWith('EXECUTION') ? 'BROWSER_EXECUTION' : 'AUTHORIZATION';
  const denied = event.stage.endsWith('DENIED') || event.stage.endsWith('REJECTED') || event.stage.endsWith('FAILED');
  trace.emit({
    level: denied ? 'WARN' : event.stage === 'EXECUTION_STARTED' ? 'DEBUG' : 'INFO',
    phase,
    event: event.stage,
    message: denied ? `Action did not pass ${phase.toLocaleLowerCase().replace('_', ' ')}.` : `Action ${event.stage.toLocaleLowerCase().replaceAll('_', ' ')}.`,
    actionType: event.actionType,
    targetId: event.targetId,
    targetLabel,
    reasonCode: event.reasonCode,
  });
}

function retainedValueLength(snapshot: Awaited<ReturnType<ExtensionController['extractDOMSnapshot']>>, field: SuppliedFormField): number | null {
  const resolution = resolveSuppliedFormField(snapshot, field, 0);
  if (!resolution.targetId) return null;
  return snapshot.elements.find((element) => element.id === resolution.targetId)?.valueLength ?? null;
}

function failurePhaseForStage(stage: string): Parameters<AgentTrace['emit']>[0]['phase'] {
  if (stage.includes('OBSERVING')) return 'PAGE_OBSERVATION';
  if (stage.includes('UNDERSTANDING')) return 'CONTENT_EXTRACTION';
  if (stage.includes('PLANNING')) return 'SLM_PLANNING';
  if (stage.includes('AUTHORIZ')) return 'AUTHORIZATION';
  if (stage.includes('GENERATING')) return 'CONTENT_GENERATION';
  if (stage.includes('READINESS')) return 'SUBMISSION_READINESS';
  if (stage.includes('SUBMITTING')) return 'COMMIT';
  if (stage.includes('EXECUTION')) return 'BROWSER_EXECUTION';
  return 'COMPLETE';
}

async function extractSnapshotWithTrace(
  controller: ExtensionController,
  trace: AgentTrace,
  eventPrefix: string,
  message: string,
  details?: Record<string, string | number | boolean | null>,
): Promise<Awaited<ReturnType<ExtensionController['extractDOMSnapshot']>>> {
  trace.emit({
    level: 'DEBUG',
    phase: 'DOM_EXTRACTION',
    event: `${eventPrefix}_STARTED`,
    message,
    details,
  });
  try {
    const snapshot = await controller.extractDOMSnapshot();
    trace.emit({
      level: 'INFO',
      phase: 'DOM_EXTRACTION',
      event: `${eventPrefix}_SUCCEEDED`,
      message: 'A minimized semantic DOM snapshot was extracted.',
      snapshotId: snapshot.snapshotId,
      details: { ...details, elementCount: snapshot.elements.length },
    });
    return snapshot;
  } catch (error) {
    trace.emit({
      level: 'ERROR',
      phase: 'DOM_EXTRACTION',
      event: `${eventPrefix}_FAILED`,
      message: 'The semantic DOM snapshot could not be extracted.',
      reasonCode: 'DOM_EXTRACTION_FAILED',
      details,
      error,
    });
    throw error;
  }
}

async function materializePlanSteps(
  goal: string,
  snapshot: Awaited<ReturnType<ExtensionController['extractDOMSnapshot']>>,
  plan: BrowserTaskPlan,
  modelManager: ReturnType<typeof getLocalModelManager>,
  trace: AgentTrace,
): Promise<{ fields: SuppliedFormField[]; generated: Set<string> }> {
  const fields: SuppliedFormField[] = [];
  const generated = new Set<string>();
  for (const [stepIndex, step] of plan.steps.entries()) {
    trace.emit({
      level: 'DEBUG', phase: 'TARGET_RESOLUTION', event: 'PLAN_STEP_MATERIALIZING',
      message: `Materializing ${step.operation} for a validated visible field.`,
      targetLabel: step.targetField,
      actionType: step.operation,
      details: { stepIndex, expectedLength: 'value' in step ? step.value.length : null },
    });
    if (step.operation === 'GENERATE_AND_TYPE') {
      const value = await generateTaskFieldContent(goal, snapshot, step, modelManager, {
        onEvent: (event) => traceGeneratedContentEvent(trace, event),
      });
      fields.push({ field: step.targetField, value });
      generated.add(normalizedFieldName(step.targetField));
    } else if (step.operation === 'SET_CHECKED') {
      fields.push({ field: step.targetField, value: String(step.checked) });
    } else {
      fields.push({ field: step.targetField, value: step.value });
    }
  }
  return { fields, generated };
}

function readMailData(fields: readonly SuppliedFormField[]): { recipients: string; subject: string; message: string } | null {
  let recipients = '';
  let subject = '';
  let message = '';
  for (const field of fields) {
    const intent = fieldIntent(field.field);
    if (intent === 'recipient') recipients = field.value;
    if (intent === 'subject') subject = field.value;
    if (intent === 'message') message = field.value;
  }
  return recipients && subject && message ? { recipients, subject, message } : null;
}


export function useAgentActions() {
  const modelManager = getLocalModelManager();
  const [entries, setEntries] = useState<ActionEntry[]>([]);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [promptDetails, setPromptDetails] = useState<string | null>(null);
  const [contentResult, setContentResult] = useState<ContentModeResult | null>(null);
  const [planSource, setPlanSource] = useState<Awaited<ReturnType<typeof analyzeBrowserTask>>['source'] | null>(null);
  const [flow, setFlow] = useState<AgentFlowState>(IDLE_FLOW);
  const [busy, setBusy] = useState(false);
  const [modelState, setModelState] = useState<LocalModelState>(modelManager.getState());
  const runInProgress = useRef(false);

  useEffect(() => {
    const unsubscribe = modelManager.subscribe(setModelState);
    void modelManager.check();
    return unsubscribe;
  }, [modelManager]);

  const setupModel = useCallback(async () => {
    const trace = createAgentTrace('model-setup');
    const unsubscribeProgress = modelManager.subscribeInferenceProgress((message) => {
      trace.emit({
        level: message.phase === 'complete' ? 'INFO' : 'DEBUG',
        phase: 'RUN',
        event: `MODEL_SETUP_${message.phase.replaceAll('-', '_').toUpperCase()}`,
        message: message.text,
        requestId: message.requestId,
        durationMs: message.timeElapsed,
        details: { phase: message.phase, progress: message.progress ?? null, modelId: message.modelId ?? null },
      });
    });
    trace.emit({ level: 'INFO', phase: 'RUN', event: 'MODEL_SETUP_REQUESTED', message: 'Local model setup was requested.' });
    try {
      await modelManager.prepare();
      trace.emit({ level: 'INFO', phase: 'COMPLETE', event: 'MODEL_SETUP_COMPLETED', message: 'Local model setup completed.' });
    } catch (error) {
      trace.emit({ level: 'ERROR', phase: 'COMPLETE', event: 'MODEL_SETUP_FAILED', message: 'Local model setup failed.', reasonCode: 'MODEL_SETUP_FAILED', error });
    } finally {
      unsubscribeProgress();
    }
  }, [modelManager]);

  const selectModel = useCallback(async (modelId: string) => {
    const trace = createAgentTrace('model-switch');
    trace.emit({ level: 'INFO', phase: 'RUN', event: 'MODEL_SWITCH_REQUESTED', message: `Switching local model to ${modelId}.`, details: { modelId } });
    try {
      await modelManager.selectModel(modelId);
      trace.emit({ level: 'INFO', phase: 'COMPLETE', event: 'MODEL_SWITCH_COMPLETED', message: `Switched local model to ${modelId}.`, details: { modelId } });
    } catch (error) {
      trace.emit({ level: 'ERROR', phase: 'COMPLETE', event: 'MODEL_SWITCH_FAILED', message: 'Switching the local model failed.', reasonCode: 'MODEL_SWITCH_FAILED', error, details: { modelId } });
    }
  }, [modelManager]);

  const addEntry = useCallback((entry: Omit<ActionEntry, 'id' | 'time'>, prefix = 'A') => {
    setEntries((previous) => [{ id: `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`, time: currentTime(), ...entry }, ...previous]);
  }, []);

  const runGeneralActions = useCallback(async (goal: string, controller: ExtensionController, trace: AgentTrace) => {
    const completedActions: string[] = [];
    const blockedActions: string[] = [];
    const actionAttempts = new Map<string, number>();
    let consecutiveBlockedActions = 0;
    const maximumModelSteps = 8;
    for (let step = 0; step < maximumModelSteps; step += 1) {
      trace.emit({ level: 'DEBUG', phase: 'SLM_PLANNING', event: 'GENERAL_ACTION_PLAN_REQUESTED', message: 'Requesting the next guarded general-page action.', details: { stepIndex: step, maximumSteps: maximumModelSteps } });
      const plan = await planActions(goal, { controller, completedActions, blockedActions });
      if (plan.status !== 'ready') throw new Error(plan.status === 'blocked' ? plan.domError : 'Enter a task goal.');
      setFlow({ stage: 'proposing', label: '4. Proposing the next action', detail: 'The model is converting the current DOM-grounded plan into a structured action proposal.' });
      const inference = await inferPlannedAction(plan);
      const targetId = 'targetId' in inference.proposal ? inference.proposal.targetId : undefined;
      const targetLabel = targetId
        ? plan.request.snapshot.elements.find((element) => element.id === targetId)?.label
        : undefined;
      trace.emit({ level: 'INFO', phase: 'TARGET_RESOLUTION', event: 'GENERAL_ACTION_PROPOSED', message: 'The local planner proposed a structured action.', actionType: inference.proposal.type, targetId, targetLabel });
      const fingerprint = actionFingerprint(inference.proposal);
      const attempts = actionAttempts.get(fingerprint) ?? 0;
      const repeatLimit = inference.proposal.type === 'SCROLL' ? 3 : 1;
      if (attempts >= repeatLimit) {
        setFlow({ stage: completedActions.length > 0 ? 'partial' : 'blocked', label: completedActions.length > 0 ? 'General-page task stopped partially' : 'No new action available', detail: 'The local planner repeated an already attempted action and stopped safely.' });
        addEntry({ status: 'BLOCKED', action: 'NO NEW ACTION AVAILABLE', capability: 'CONTEXT', note: 'The local planner repeated an already attempted action and stopped safely.' }, 'W');
        trace.emit({ level: 'WARN', phase: 'COMPLETE', event: 'RUN_STOPPED_REPEATED_ACTION', message: 'The planner repeated an already attempted action.', reasonCode: 'REPEATED_ACTION', details: { completedFields: completedActions.length } });
        return;
      }
      actionAttempts.set(fingerprint, attempts + 1);
      setFlow({ stage: 'validating', label: '5. Validating and authorizing the action', detail: 'The proposal is being structurally validated and checked against the current capability policy.' });
      setFlow({ stage: 'authorizing', label: '6. Authorizing the action', detail: 'The validated action is being checked against the live DOM snapshot and capability policy.' });
      const execution = await executeProposalSafely(inference.proposal, plan, controller, {
        onEvent: (event) => {
          traceProposalExecution(trace, event, targetLabel);
          if (event.stage === 'EXECUTION_STARTED') {
            setFlow({ stage: 'executing', label: '7. Executing the action', detail: 'The validated proposal is now being carried out against the live page.' });
          }
        },
      });
      addEntry({ status: execution.allowed ? 'APPROVED' : 'BLOCKED', action: formatProposal(inference.proposal), capability: inference.proposal.type, note: execution.allowed ? 'Executed after structured-output and capability validation.' : `Action was blocked: ${execution.reasonCode}` }, execution.allowed ? 'A' : 'W');
      if (execution.allowed) {
        setContentResult(null);
        consecutiveBlockedActions = 0;
        completedActions.push(fingerprint);
        setFlow({ stage: 'reobserving', label: '6. Re-observing the page', detail: 'A fresh DOM snapshot will be taken before the next action or completion check.' });
      } else {
        blockedActions.push(fingerprint);
        consecutiveBlockedActions += 1;
        if (consecutiveBlockedActions >= 2) {
          setFlow({ stage: completedActions.length > 0 ? 'partial' : 'blocked', label: completedActions.length > 0 ? 'General-page task stopped partially' : 'General-page actions blocked', detail: 'Two consecutive action proposals were denied by the deterministic security pipeline.' });
          trace.emit({ level: 'WARN', phase: 'COMPLETE', event: 'RUN_STOPPED_ACTIONS_BLOCKED', message: 'Two consecutive actions were blocked.', reasonCode: execution.reasonCode, details: { completedFields: completedActions.length } });
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, POST_ACTION_PAUSE_MS));
    }
    setFlow({ stage: 'partial', label: 'General-page step limit reached', detail: 'The guarded planner stopped after eight actions. Completed actions were preserved.' });
    addEntry({ status: 'PARTIAL', action: 'MODEL STEP LIMIT REACHED', capability: 'CONTEXT', note: 'The guarded planner stopped after eight actions. Completed actions were preserved.' }, 'W');
    trace.emit({ level: 'WARN', phase: 'COMPLETE', event: 'RUN_STEP_LIMIT_REACHED', message: 'The guarded planner reached its action limit.', reasonCode: 'STEP_LIMIT', details: { maximumSteps: maximumModelSteps } });
  }, [addEntry]);

  const run = useCallback(async (request: AgentRunRequest) => {
    const trace = createAgentTrace();
    trace.emit({ level: 'INFO', phase: 'RUN', event: 'RUN_REQUESTED', message: 'An agent run was requested.', details: { fieldCount: request.fields?.length ?? 0 } });
    let normalizedGoal = request.goal.trim();
    if (!normalizedGoal) {
      trace.emit({ level: 'WARN', phase: 'COMPLETE', event: 'RUN_REJECTED_EMPTY_GOAL', message: 'The run was rejected because the task instruction was empty.', reasonCode: 'EMPTY_GOAL' });
      setEntries([]); setPrompt(null); setPromptDetails(null); setPlanSource(null); setContentResult(null); setFlow(IDLE_FLOW); return;
    }
    const promptMode = classifyPromptMode(normalizedGoal);
    // Browser-action and mixed tasks require the local SLM. Pure content
    // requests still flow through the content subsystem and may prepare the
    // model on demand, so they are allowed to start from an unprepared state.
    if (promptMode !== 'CONTENT' && modelManager.getState().status !== 'ready') {
      setFlow({ stage: 'blocked', label: 'Local SLM is not ready', detail: 'Download and prepare the local model before starting a task.' });
      addEntry({ status: 'BLOCKED', action: 'LOCAL SLM NOT READY', capability: 'CONTEXT', note: 'Task execution did not start. Prepare the local model first so the prompt is actually planned by the SLM.' }, 'W');
      trace.emit({ level: 'ERROR', phase: 'COMPLETE', event: 'RUN_REJECTED_MODEL_NOT_READY', message: 'The local SLM was not ready.', reasonCode: 'MODEL_NOT_READY', details: { status: modelManager.getState().status } });
      return;
    }
    if (runInProgress.current) {
      addEntry({ status: 'BLOCKED', action: 'RUN ALREADY IN PROGRESS', capability: 'CONTEXT', note: 'A second run cannot modify the same page while the first run is active.' }, 'W');
      trace.emit({ level: 'WARN', phase: 'COMPLETE', event: 'RUN_REJECTED_ALREADY_RUNNING', message: 'Another run was already in progress.', reasonCode: 'RUN_IN_PROGRESS' });
      return;
    }

    runInProgress.current = true;
    setBusy(true);
    setPrompt(null);
    setPromptDetails(null);
    setPlanSource(null);
    setContentResult(null);
    setFlow({ stage: 'observing', label: '1. Observing the active page', detail: 'Binding this run to one tab and extracting a minimized semantic DOM snapshot.' });
    const controller = new ExtensionController();
    let currentStage = 'OBSERVING PAGE';
    let terminalLogged = false;
    const finish = (level: 'INFO' | 'WARN' | 'ERROR', event: string, message: string, reasonCode?: string, details?: Record<string, string | number | boolean | null>) => {
      trace.emit({ level, phase: 'COMPLETE', event, message, reasonCode, details });
      terminalLogged = true;
    };
    const unsubscribeProgress = modelManager.subscribeInferenceProgress((message) => {
      const contentPhase = currentStage.includes('GENERATING');
      trace.emit({
        level: message.phase === 'complete' ? 'INFO' : 'DEBUG',
        phase: contentPhase ? 'CONTENT_GENERATION' : 'SLM_PLANNING',
        event: `MODEL_${message.phase.replaceAll('-', '_').toUpperCase()}`,
        message: message.text,
        requestId: message.requestId,
        durationMs: message.timeElapsed,
        details: { phase: message.phase, progress: message.progress ?? null, modelId: message.modelId ?? null },
      });
    });
    trace.emit({ level: 'INFO', phase: 'RUN', event: 'RUN_STARTED', message: 'The guarded agent run started.' });

    try {
      trace.emit({ level: 'DEBUG', phase: 'PAGE_OBSERVATION', event: 'ACTIVE_PAGE_BINDING_STARTED', message: 'Binding the run to the active HTTP(S) page.' });
      let activePage: Awaited<ReturnType<ExtensionController['bindToActivePage']>>;
      try {
        activePage = await controller.bindToActivePage();
      } catch (error) {
        trace.emit({ level: 'ERROR', phase: 'PAGE_OBSERVATION', event: 'ACTIVE_PAGE_BINDING_FAILED', message: 'The active webpage could not be pinned for this run.', reasonCode: 'ACTIVE_PAGE_BINDING_FAILED', error });
        throw error;
      }
      trace.emit({ level: 'INFO', phase: 'PAGE_OBSERVATION', event: 'ACTIVE_PAGE_BOUND', message: 'The active webpage was pinned for this run.' });
      addEntry({ status: 'APPROVED', action: 'OBSERVED CURRENT WEBPAGE', capability: 'CONTEXT', note: `Pinned this run to ${activePage.title || activePage.url}.` });

      const contentOps = createDefaultContentUnderstandingOperations(controller, modelManager);
      setFlow({ stage: 'understanding', label: '2. Understanding the task and page content', detail: 'The task is routed deterministically; content requests use the content subsystem, and mixed requests can gate browser actions on page evidence.' });
      currentStage = 'UNDERSTANDING TASK';
      trace.emit({ level: 'INFO', phase: 'CONTENT_EXTRACTION', event: 'CONTENT_PREVIEW_REQUESTED', message: 'Routing the task through the content understanding subsystem when needed.' });
      let preflight = await prepareAgentTask(normalizedGoal, { contentOps });
      if (preflight.contentResult) {
        trace.emit({
          level: 'INFO',
          phase: 'CONTENT_EXTRACTION',
          event: 'CONTENT_PREVIEW_READY',
          message: 'The content subsystem returned a grounded result.',
          details: { task: preflight.contentResult.task, queryLength: preflight.contentResult.query.length },
        });
        addEntry({
          status: 'APPROVED',
          action: preflight.route.mode === 'CONTENT_ONLY' ? 'UNDERSTOOD PAGE CONTENT' : 'RETRIEVED PAGE EVIDENCE',
          capability: 'READ',
          note: preflight.route.mode === 'CONTENT_ONLY'
            ? 'The request was answered by the content subsystem before any browser action was considered.'
            : 'The content subsystem retrieved page evidence for the mixed task preflight.',
        });
        try {
          const contentSnapshot = await controller.extractContentSnapshot();
          const result = buildContentModeResult(preflight.contentResult.query || normalizedGoal, contentSnapshot);
          setContentResult(result);
        } catch (error) {
          trace.emit({ level: 'WARN', phase: 'CONTENT_EXTRACTION', event: 'CONTENT_DISPLAY_REFRESH_FAILED', message: 'The legacy content display snapshot could not be refreshed.', error });
        }
      }
      if (preflight.decisionResult) {
        trace.emit({
          level: 'INFO',
          phase: 'CONTENT_EXTRACTION',
          event: 'CONTENT_DECISION_READY',
          message: 'The page evidence was checked before authorizing the browser branch.',
          details: { evidenceCount: preflight.decisionResult.result.evidence.length },
        });
      }
      if (preflight.status === 'content') {
        setFlow({ stage: 'completed', label: 'Task completed', detail: 'The request was answered entirely by the content subsystem.' });
        finish('INFO', 'RUN_COMPLETED', 'The content-understanding task completed.', undefined, {
          task: preflight.contentResult?.task ?? 'SUMMARIZE',
        });
        return;
      }
      if (preflight.status === 'blocked') {
        setFlow({ stage: 'blocked', label: 'Task blocked safely', detail: preflight.blockedReason ?? 'The task could not proceed safely.' });
        addEntry({
          status: 'BLOCKED',
          action: 'CONTENT PRE-FLIGHT BLOCKED',
          capability: 'READ',
          note: preflight.blockedReason ?? 'The mixed task did not produce enough evidence for safe browser execution.',
        }, 'W');
        finish('WARN', 'RUN_BLOCKED_NO_EVIDENCE', preflight.blockedReason ?? 'The mixed task was blocked.', preflight.blockedCode ?? 'INSUFFICIENT_EVIDENCE');
        return;
      }
      if (preflight.browserGoal && preflight.browserGoal !== normalizedGoal) {
        normalizedGoal = preflight.browserGoal;
      }
      const refreshedPage = await controller.bindToActivePage();
      if (refreshedPage.url !== activePage.url || refreshedPage.title !== activePage.title) {
        trace.emit({
          level: 'WARN',
          phase: 'PAGE_OBSERVATION',
          event: 'PAGE_CHANGED_BEFORE_ACTIONS',
          message: 'The page changed before browser execution. Refreshing the content preflight.',
          details: { previousUrl: activePage.url, currentUrl: refreshedPage.url },
        });
        activePage = refreshedPage;
        setFlow({ stage: 'understanding', label: '2. Re-checking the page', detail: 'The page changed before browser execution, so the content preflight is being refreshed.' });
        preflight = await prepareAgentTask(normalizedGoal, { contentOps });
        if (preflight.contentResult) {
          try {
            const contentSnapshot = await controller.extractContentSnapshot();
            const result = buildContentModeResult(preflight.contentResult.query || normalizedGoal, contentSnapshot);
            setContentResult(result);
          } catch (error) {
            trace.emit({ level: 'WARN', phase: 'CONTENT_EXTRACTION', event: 'CONTENT_DISPLAY_REFRESH_FAILED', message: 'The legacy content display snapshot could not be refreshed.', error });
          }
        }
        if (preflight.status === 'content') {
          setFlow({ stage: 'completed', label: 'Task completed', detail: 'The request was answered entirely by the refreshed content preflight.' });
          finish('INFO', 'RUN_COMPLETED', 'The content-understanding task completed after a page refresh.', undefined, {
            task: preflight.contentResult?.task ?? 'SUMMARIZE',
          });
          return;
        }
        if (preflight.status === 'blocked') {
          setFlow({ stage: 'blocked', label: 'Task blocked safely', detail: preflight.blockedReason ?? 'The refreshed page did not provide enough evidence to proceed safely.' });
          addEntry({
            status: 'BLOCKED',
            action: 'CONTENT PRE-FLIGHT BLOCKED',
            capability: 'READ',
            note: preflight.blockedReason ?? 'The refreshed page did not produce enough evidence for safe browser execution.',
          }, 'W');
          finish('WARN', 'RUN_BLOCKED_NO_EVIDENCE', preflight.blockedReason ?? 'The refreshed mixed task was blocked.', preflight.blockedCode ?? 'INSUFFICIENT_EVIDENCE');
          return;
        }
        if (preflight.browserGoal && preflight.browserGoal !== normalizedGoal) {
          normalizedGoal = preflight.browserGoal;
        }
      }

      currentStage = 'PLANNING';
      setFlow({ stage: 'planning', label: '2–4. Building and validating the SLM task plan', detail: 'Page capabilities and the user prompt are being sent to the local SLM as a strict JSON planning request.' });
      const initialSnapshot = await extractSnapshotWithTrace(
        controller,
        trace,
        'INITIAL_SNAPSHOT_EXTRACTION',
        'Extracting the initial minimized semantic DOM snapshot.',
      );
      let workflowFields = [...(request.fields ?? [])];
      let workflowSubmit = request.submit === true;
      let generatedFields = new Set<string>();
      let pageMode: BrowserTaskPlan['pageMode'] = detectPageCapabilities(initialSnapshot).mode;
      const initialCapabilities = detectPageCapabilities(initialSnapshot);
      trace.emit({ level: 'INFO', phase: 'CAPABILITY_DETECTION', event: 'PAGE_CAPABILITIES_DETECTED', message: 'Page capabilities were derived from the live semantic DOM.', snapshotId: initialSnapshot.snapshotId, pageMode, details: { fieldCount: initialCapabilities.editableFields.length, capabilityCount: initialCapabilities.commitControls.length } });

      if (!hasExplicitFormFields(workflowFields)) {
        trace.emit({ level: 'INFO', phase: 'SLM_PLANNING', event: 'TASK_PLAN_REQUESTED', message: 'Requesting a strict DOM-grounded task plan from the local SLM.', snapshotId: initialSnapshot.snapshotId, pageMode });
        const analysis = await analyzeBrowserTask(normalizedGoal, initialSnapshot, modelManager, {
          onEvent: (event) => traceTaskPlanAnalysisEvent(trace, event),
        });
        analysis.attempts.forEach((attempt) => tracePlanAttempt(trace, attempt));
        pageMode = analysis.plan.pageMode;
        setPlanSource(analysis.source);
        setPrompt(formatTaskPlanSummary(analysis));
        setPromptDetails(planDetails(analysis));

        if (analysis.source === 'deterministic-fallback') {
          if (!deterministicRecoveryIsExecutable(analysis)) {
            setFlow({ stage: 'blocked', label: 'No safe execution plan', detail: 'SLM planning failed and deterministic recovery did not pass semantic validation.' });
            addEntry({ status: 'BLOCKED', action: 'SLM TASK PLAN NOT AVAILABLE', capability: 'CONTEXT', note: analysis.summary }, 'W');
            finish('ERROR', 'RUN_BLOCKED_NO_SAFE_PLAN', 'No compatible SLM or deterministic recovery plan was available.', 'NO_SAFE_PLAN');
            return;
          }
          setFlow({ stage: 'planning', label: 'Safe execution plan recovered', detail: 'Both SLM planning attempts were incompatible. A DOM-grounded recovery plan passed the normal validation pipeline.' });
          addEntry({ status: 'APPROVED', action: 'RECOVERED SAFE EXECUTION PLAN', capability: 'CONTEXT', note: 'Both SLM planning attempts were incompatible. A DOM-grounded recovery plan passed semantic validation and will continue through the normal security and verification pipeline.' });
          trace.emit({ level: 'INFO', phase: 'PLAN_RECOVERY', event: 'SAFE_PLAN_RECOVERED', message: 'A validated deterministic recovery plan will continue through normal security checks.', pageMode, details: { stepCount: analysis.plan.steps.length, commit: analysis.plan.commit, planSource: analysis.source } });
        } else if (analysis.source === 'slm-repair') {
          addEntry({ status: 'APPROVED', action: 'REPAIRED INCOMPATIBLE PLAN', capability: 'CONTEXT', note: 'The first SLM plan conflicted with live page capabilities. One focused repair produced a compatible plan.' });
        } else {
          addEntry({ status: 'APPROVED', action: `PLANNED ${analysis.plan.pageMode}`, capability: 'CONTEXT', note: `slm: ${analysis.summary}` });
        }

        if (analysis.plan.steps.length === 0) {
          if (analysis.plan.pageMode === 'GENERAL_PAGE') {
            setFlow({ stage: 'executing', label: '5. Executing guarded general-page actions', detail: 'Each model proposal must pass schema validation and the deterministic capability gate.' });
            currentStage = 'GENERAL ACTION EXECUTION';
            await runGeneralActions(normalizedGoal, controller, trace);
            terminalLogged = true;
            return;
          }
          setFlow({ stage: 'blocked', label: 'No executable steps', detail: 'The validated plan did not contain safe field work for this page.' });
          addEntry({ status: 'BLOCKED', action: 'NO EXECUTABLE FIELD STEPS', capability: 'CONTEXT', note: analysis.plan.unresolved.map((issue) => issue.message).join(' ') || 'The task plan did not contain safe field work.' }, 'W');
          finish('ERROR', 'RUN_BLOCKED_NO_EXECUTABLE_STEPS', 'The validated plan contained no executable field steps.', 'NO_EXECUTABLE_STEPS');
          return;
        }

        currentStage = 'GENERATING CONTENT';
        setFlow({ stage: 'generating', label: '5. Generating requested field content', detail: 'A field-specific SLM request creates final text; validation rejects prompt residue, placeholders, and incomplete output.' });
        if (analysis.plan.steps.some((step) => step.operation === 'GENERATE_AND_TYPE')) {
          addEntry({ status: 'PROPOSED', action: 'GENERATING REQUESTED FIELD CONTENT', capability: 'CONTEXT', note: 'The local SLM is producing final field text. Nothing is typed until content validation succeeds.' });
        }
        const materialized = await materializePlanSteps(normalizedGoal, initialSnapshot, analysis.plan, modelManager, trace);
        workflowFields = materialized.fields;
        generatedFields = materialized.generated;
        workflowSubmit = analysis.plan.commit !== 'NONE';
      }

      if (pageMode === 'MAIL_COMPOSER') {
        setFlow({ stage: 'executing', label: '6. Executing the mail-composer plan', detail: 'Recipient, subject, and message are applied through the guarded mail adapter.' });
        currentStage = 'MAIL COMPOSER EXECUTION';
        const mail = readMailData(workflowFields);
        if (!mail) {
          setFlow({ stage: 'blocked', label: 'Mail plan is incomplete', detail: 'The plan must provide recipient, subject, and message before the mail adapter can run.' });
          addEntry({ status: 'BLOCKED', action: 'MAIL PLAN INCOMPLETE', capability: 'CONTEXT', note: 'A mail composer requires recipient, subject, and message steps.' }, 'W');
          finish('ERROR', 'RUN_BLOCKED_MAIL_PLAN_INCOMPLETE', 'The mail plan did not contain all required compose fields.', 'MAIL_PLAN_INCOMPLETE');
          return;
        }
        trace.emit({ level: 'INFO', phase: 'BROWSER_EXECUTION', event: 'MAIL_COMPOSER_EXECUTION_STARTED', message: 'Executing the guarded mail-composer adapter.', actionType: workflowSubmit ? 'CLICK' : 'TYPE', details: { commit: workflowSubmit ? 'SEND' : 'NONE', fieldCount: workflowFields.length } });
        const result = await controller.composeEmail({ ...mail, send: workflowSubmit });
        setFlow(result.success
          ? { stage: 'completed', label: 'Task completed', detail: workflowSubmit ? 'The mail adapter confirmed the requested send operation.' : 'The mail draft fields were filled and verified.' }
          : { stage: 'blocked', label: 'Mail execution failed', detail: result.error });
        if (result.success) {
          setContentResult(null);
        }
        addEntry({ status: result.success ? 'APPROVED' : 'BLOCKED', action: workflowSubmit ? 'COMPOSE AND SEND EMAIL' : 'COMPOSE EMAIL DRAFT', capability: workflowSubmit ? 'CLICK' : 'TYPE', note: result.success ? 'The dedicated mail-composer adapter verified all fields and the requested commit state.' : result.error }, result.success ? 'A' : 'W');
        finish(result.success ? 'INFO' : 'ERROR', result.success ? 'RUN_COMPLETED' : 'RUN_BLOCKED_MAIL_EXECUTION', result.success ? 'The mail-composer task completed.' : 'The mail-composer task failed.', result.success ? undefined : result.error);
        return;
      }

      currentStage = 'FORM EXECUTION';
      setFlow({ stage: 'executing', label: '6. Executing validated field steps', detail: 'Each field is resolved against the latest verified snapshot, capability-checked, written, and then re-read for verification.' });
      const completedKeys = new Set<string>();
      let completedFields = 0;
      let failedFields = 0;
      let currentSnapshot = initialSnapshot;
      for (const [index] of workflowFields.entries()) {
        const resolution = resolveNextSuppliedFormField(currentSnapshot, workflowFields, completedKeys);
        if (!resolution) break;
        completedKeys.add(resolution.fieldKey);
        trace.emit({ level: resolution.status === 'action' || resolution.status === 'satisfied' ? 'INFO' : 'WARN', phase: 'TARGET_RESOLUTION', event: `FIELD_${resolution.status.toUpperCase()}`, message: `Field resolution returned ${resolution.status}.`, snapshotId: currentSnapshot.snapshotId, targetId: resolution.targetId, targetLabel: resolution.field.field, actionType: resolution.action?.type, details: { stepIndex: index, expectedLength: resolution.field.value.length } });
        if (resolution.status === 'satisfied') {
          completedFields += 1;
          addEntry({ status: 'APPROVED', action: `VERIFIED ${resolution.field.field}`, capability: 'CONTEXT', note: 'The requested field was already satisfied.' });
          continue;
        }
        if (resolution.status !== 'action' || !resolution.action) {
          failedFields += 1;
          addEntry({ status: completedFields > 0 ? 'PARTIAL' : 'BLOCKED', action: `FIELD ${resolution.field.field}`, capability: 'CONTEXT', note: resolution.reason }, 'W');
          continue;
        }

        const plan = createDeterministicExecutionPlan(normalizedGoal, currentSnapshot);
        const proposal = createActionProposal(resolution.action, plan.request.requestId, currentSnapshot.snapshotId);
        currentStage = 'AUTHORIZING ACTION';
        setFlow({ stage: 'authorizing', label: '6. Authorizing the action', detail: 'The proposed action is being validated against the live snapshot and capability policy.' });
        const execution = await executeProposalSafely(proposal, plan, controller, {
          onEvent: (event) => {
            traceProposalExecution(trace, event, resolution.field.field);
            if (event.stage === 'EXECUTION_STARTED') {
              setFlow({ stage: 'executing', label: '7. Executing validated field steps', detail: 'The proposed field write is now being carried out against the live page.' });
            }
          },
        });
        if (!execution.allowed) {
          failedFields += 1;
          addEntry({ status: completedFields > 0 ? 'PARTIAL' : 'BLOCKED', action: formatProposal(proposal), capability: proposal.type, note: `Field action was blocked: ${execution.reasonCode}` }, 'W');
          continue;
        }
        setContentResult(null);
        let verified = false;
        let latestSnapshot = currentSnapshot;
        if (canTrustExecutionResult(proposal, resolution.field.value, execution.result)) {
          verified = true;
          trace.emit({
            level: 'INFO',
            phase: 'FIELD_VERIFICATION',
            event: 'VALUE_RETAINED',
            message: 'The page retained the complete field value.',
            snapshotId: currentSnapshot.snapshotId,
            targetId: resolution.targetId,
            targetLabel: resolution.field.field,
            details: { expectedLength: resolution.field.value.length, retainedLength: resolution.field.value.length },
          });
        } else {
          const fresh = await extractSnapshotWithTrace(
            controller,
            trace,
            'FIELD_VERIFICATION_SNAPSHOT',
            'Refreshing the semantic DOM to verify the complete retained field value.',
            { stepIndex: index },
          );
          verified = isSuppliedFormFieldRetained(fresh, resolution.field);
          latestSnapshot = fresh;
          trace.emit({ level: verified ? 'INFO' : 'WARN', phase: 'FIELD_VERIFICATION', event: verified ? 'VALUE_RETAINED' : 'VALUE_NOT_RETAINED', message: verified ? 'The page retained the complete field value.' : 'The page did not retain the complete field value.', snapshotId: fresh.snapshotId, targetId: resolution.targetId, targetLabel: resolution.field.field, details: { expectedLength: resolution.field.value.length, retainedLength: retainedValueLength(fresh, resolution.field) } });
        }
        if (!verified && proposal.type === 'TYPE') {
          addEntry({ status: 'PROPOSED', action: `RETRYING ${resolution.field.field}`, capability: 'TYPE', note: 'The first write did not retain the complete value. A fresh DOM target will be resolved and retried once.' });
          trace.emit({ level: 'WARN', phase: 'FIELD_VERIFICATION', event: 'TYPE_RETRY_REQUESTED', message: 'The first write was not retained; resolving a fresh target for one retry.', targetId: resolution.targetId, targetLabel: resolution.field.field, details: { retry: true, expectedLength: resolution.field.value.length } });
          await new Promise((resolve) => setTimeout(resolve, RETRY_PAUSE_MS));
          const retrySnapshot = await extractSnapshotWithTrace(
            controller,
            trace,
            'RETRY_TARGET_SNAPSHOT',
            'Refreshing the semantic DOM before resolving the one allowed typing retry.',
            { stepIndex: index, retry: true },
          );
          const retryResolution = resolveSuppliedFormField(retrySnapshot, resolution.field, index);
          trace.emit({ level: retryResolution.status === 'action' ? 'INFO' : 'WARN', phase: 'TARGET_RESOLUTION', event: 'RETRY_TARGET_RESOLVED', message: `Retry target resolution returned ${retryResolution.status}.`, snapshotId: retrySnapshot.snapshotId, targetId: retryResolution.targetId, targetLabel: resolution.field.field, details: { retry: true } });
          if (retryResolution.status === 'action' && retryResolution.action?.type === 'TYPE') {
          const retryPlan = createDeterministicExecutionPlan(normalizedGoal, retrySnapshot);
          const retryProposal = createActionProposal(retryResolution.action, retryPlan.request.requestId, retrySnapshot.snapshotId);
           currentStage = 'AUTHORIZING ACTION';
           setFlow({ stage: 'authorizing', label: '6. Authorizing the retry', detail: 'The retry proposal is being validated against the refreshed snapshot and capability policy.' });
           const retryExecution = await executeProposalSafely(retryProposal, retryPlan, controller, {
            onEvent: (event) => {
              traceProposalExecution(trace, event, resolution.field.field);
              if (event.stage === 'EXECUTION_STARTED') {
                setFlow({ stage: 'executing', label: '7. Executing the retry', detail: 'The retry write is now being carried out against the live page.' });
              }
            },
          });
            if (retryExecution.allowed) {
              setContentResult(null);
              await new Promise((resolve) => setTimeout(resolve, RETRY_PAUSE_MS));
              const retryFresh = await extractSnapshotWithTrace(
                controller,
                trace,
                'RETRY_VERIFICATION_SNAPSHOT',
                'Refreshing the semantic DOM to verify the retry result.',
                { stepIndex: index, retry: true },
              );
              latestSnapshot = retryFresh;
              verified = isSuppliedFormFieldRetained(retryFresh, resolution.field);
              trace.emit({ level: verified ? 'INFO' : 'WARN', phase: 'FIELD_VERIFICATION', event: verified ? 'RETRY_VALUE_RETAINED' : 'RETRY_VALUE_NOT_RETAINED', message: verified ? 'The retry retained the complete field value.' : 'The retry did not retain the complete field value.', snapshotId: retryFresh.snapshotId, targetId: retryResolution.targetId, targetLabel: resolution.field.field, details: { retry: true, expectedLength: resolution.field.value.length, retainedLength: retainedValueLength(retryFresh, resolution.field) } });
            }
          }
        }
        currentSnapshot = latestSnapshot;
        if (!verified) {
          failedFields += 1;
          addEntry({ status: completedFields > 0 ? 'PARTIAL' : 'BLOCKED', action: `VERIFY ${resolution.field.field}`, capability: 'CONTEXT', note: 'The page retained only a partial/different value, or reverted the field after typing. The write was retried once and was not accepted.' }, 'W');
          continue;
        }
        completedFields += 1;
        const generated = generatedFields.has(normalizedFieldName(resolution.field.field));
        addEntry({ status: 'APPROVED', action: `${generated ? 'GENERATED AND FILLED' : 'FILLED'} ${resolution.field.field}`, capability: proposal.type, note: generated ? 'The local SLM generated final field content, which was validated, typed, and verified.' : 'The exact requested value was typed and verified. Values are not printed in the activity log.' });
      }

      if (!workflowSubmit) {
        setFlow({ stage: failedFields > 0 ? 'partial' : 'completed', label: failedFields > 0 ? 'Task partially completed' : 'Task completed', detail: `${completedFields} requested field(s) were completed; the form was not submitted.` });
        addEntry({ status: failedFields > 0 ? 'PARTIAL' : 'APPROVED', action: failedFields > 0 ? 'FORM PARTIALLY COMPLETE' : 'FORM FIELD WORK COMPLETE', capability: 'CONTEXT', note: `${completedFields} requested field(s) completed. The form was not submitted.` }, failedFields > 0 ? 'W' : 'A');
        finish(failedFields > 0 ? 'WARN' : 'INFO', failedFields > 0 ? 'RUN_PARTIALLY_COMPLETED' : 'RUN_COMPLETED', failedFields > 0 ? 'The requested field workflow completed partially.' : 'The requested field workflow completed.', failedFields > 0 ? 'FIELD_FAILURE' : undefined, { completedFields, failedFields, commit: 'NONE' });
        return;
      }

      currentStage = 'CHECKING SUBMISSION READINESS';
      setFlow({ stage: 'verifying', label: '7. Verifying submission readiness', detail: 'The agent checks required fields, validity, and retained values before any commit click.' });
      addEntry({ status: 'PROPOSED', action: 'CHECKING SUBMISSION READINESS', capability: 'CONTEXT', note: 'Requested field work is complete. Required and invalid controls are checked only now, before the commit action.' });
      trace.emit({ level: 'INFO', phase: 'SUBMISSION_READINESS', event: 'READINESS_CHECK_STARTED', message: 'Checking required and invalid fields before the explicit commit.' });
      const submitSnapshot = await extractSnapshotWithTrace(
        controller,
        trace,
        'SUBMISSION_READINESS_SNAPSHOT',
        'Refreshing the semantic DOM before submission-readiness checks.',
      );
      const readiness = analyzeFormSubmissionReadiness(submitSnapshot, workflowFields);
      trace.emit({ level: readiness.ready && failedFields === 0 ? 'INFO' : 'WARN', phase: 'SUBMISSION_READINESS', event: readiness.ready && failedFields === 0 ? 'SUBMISSION_READY' : 'SUBMISSION_BLOCKED', message: readiness.ready && failedFields === 0 ? 'The form is ready for the explicitly authorized commit.' : readiness.blockers.join(' ') || 'At least one requested field failed.', snapshotId: submitSnapshot.snapshotId, reasonCode: readiness.ready && failedFields === 0 ? undefined : 'SUBMISSION_NOT_READY', details: { blockerCount: readiness.blockers.length, failedFields } });
      if (failedFields > 0 || !readiness.ready) {
        setFlow({ stage: 'blocked', label: 'Submission blocked safely', detail: [...(failedFields ? ['At least one requested field failed.'] : []), ...readiness.blockers].join(' ') });
        addEntry({ status: completedFields > 0 ? 'PARTIAL' : 'BLOCKED', action: 'SUBMIT NOT ATTEMPTED', capability: 'CLICK', note: [...(failedFields ? ['At least one requested field could not be completed.'] : []), ...readiness.blockers].join(' ') }, 'W');
        finish(completedFields > 0 ? 'WARN' : 'ERROR', completedFields > 0 ? 'RUN_PARTIALLY_COMPLETED' : 'RUN_BLOCKED_SUBMISSION_NOT_READY', 'Submission was not attempted because readiness checks failed.', 'SUBMISSION_NOT_READY', { completedFields, failedFields, blockerCount: readiness.blockers.length });
        return;
      }

      const submitAction = resolveExplicitSubmitAction(submitSnapshot);
      if (!submitAction) {
        setFlow({ stage: 'blocked', label: 'Submission control not found', detail: 'No enabled submit or send control could be resolved from the fresh page snapshot.' });
        addEntry({ status: completedFields > 0 ? 'PARTIAL' : 'BLOCKED', action: 'SUBMIT NOT ATTEMPTED', capability: 'CLICK', note: 'No enabled submit/send control was found.' }, 'W');
        finish(completedFields > 0 ? 'WARN' : 'ERROR', 'RUN_BLOCKED_COMMIT_TARGET_MISSING', 'No enabled commit control was found.', 'COMMIT_TARGET_NOT_FOUND', { completedFields });
        return;
      }
      currentStage = 'SUBMITTING';
      setFlow({ stage: 'authorizing', label: '8. Authorizing the commit', detail: 'The submit/send action is being checked against the current snapshot and policy before execution.' });
      setFlow({ stage: 'committing', label: '8. Performing the explicit commit', detail: 'The submit/send action is capability-gated and must be confirmed by the page.' });
      trace.emit({ level: 'INFO', phase: 'COMMIT', event: 'COMMIT_STARTED', message: 'Executing the explicitly authorized form commit.', actionType: submitAction.type, ...('targetId' in submitAction ? { targetId: submitAction.targetId } : {}) });
      const submitPlan = createDeterministicExecutionPlan(`${normalizedGoal} submit`, submitSnapshot);
      const proposal = createActionProposal(submitAction, submitPlan.request.requestId, submitSnapshot.snapshotId);
      const execution = await executeProposalSafely(proposal, submitPlan, controller, {
        confirmFormSubmission: true,
        onEvent: (event) => {
          traceProposalExecution(trace, event, 'Submit');
          if (event.stage === 'EXECUTION_STARTED') {
            setFlow({ stage: 'executing', label: '9. Executing the commit', detail: 'The confirmed commit is now being performed against the live page.' });
          }
        },
      });
      setFlow(execution.allowed
        ? { stage: 'completed', label: 'Task completed', detail: 'The page confirmed the requested submission.' }
        : { stage: 'blocked', label: 'Submission was not confirmed', detail: `The page did not confirm the commit: ${execution.reasonCode}` });
      if (execution.allowed) {
        setContentResult(null);
      }
      addEntry({ status: execution.allowed ? 'APPROVED' : completedFields > 0 ? 'PARTIAL' : 'BLOCKED', action: execution.allowed ? 'FORM SUBMISSION CONFIRMED' : 'FORM SUBMISSION NOT CONFIRMED', capability: 'CLICK', note: execution.allowed ? 'Requested fields were completed and the page confirmed submission.' : `Completed field work was preserved. Submission failed: ${execution.reasonCode}` }, execution.allowed ? 'A' : 'W');
      finish(execution.allowed ? 'INFO' : 'ERROR', execution.allowed ? 'RUN_COMPLETED' : 'RUN_BLOCKED_COMMIT_NOT_CONFIRMED', execution.allowed ? 'The page confirmed the requested submission.' : 'The page did not confirm the requested submission.', execution.allowed ? undefined : execution.reasonCode, { completedFields, failedFields, commit: 'SUBMIT' });
    } catch (error) {
      const safeError = serializeAgentError(error);
      setFlow({ stage: 'blocked', label: `${currentStage} failed`, detail: safeError.message });
      addEntry({ status: 'BLOCKED', action: `${currentStage} FAILED`, capability: 'CONTEXT', note: safeError.message }, 'W');
      const failurePhase = failurePhaseForStage(currentStage);
      trace.emit({ level: 'ERROR', phase: failurePhase, event: `${currentStage.replaceAll(' ', '_')}_FAILED`, message: `${currentStage} failed.`, reasonCode: failurePhase === 'CONTENT_GENERATION' ? 'CONTENT_GENERATION_FAILED' : 'RUN_FAILED', error });
      terminalLogged = true;
    } finally {
      if (!terminalLogged) trace.emit({ level: 'DEBUG', phase: 'COMPLETE', event: 'RUN_FINISHED', message: 'The run exited without an additional terminal event.' });
      unsubscribeProgress();
      runInProgress.current = false;
      setBusy(false);
    }
  }, [addEntry, modelManager, runGeneralActions]);

  const clear = useCallback(() => { setEntries([]); setPrompt(null); setPromptDetails(null); setPlanSource(null); setContentResult(null); setFlow(IDLE_FLOW); }, []);

  const modelOptions = modelManager.getModelOptions();
  const selectedModelId = modelManager.getSelectedModelId();

  return { entries, prompt, promptDetails, contentResult, planSource, flow, busy, modelState, setupModel, selectModel, modelOptions, selectedModelId, run, clear };
}
