import { useCallback, useEffect, useRef, useState } from 'react';

import type { ActionProposal } from '../contracts/action-schema';
import type { AgentRunRequest } from '../contracts/form-task-schema';
import { createActionProposal } from '../model/action-contract';
import { getLocalModelManager, type LocalModelState } from '../model/local-model-manager';
import { executeProposalSafely } from '../slm/execution';
import {
  analyzeFormSubmissionReadiness,
  hasExplicitFormFields,
  resolveExplicitSubmitAction,
  resolveNextSuppliedFormField,
} from '../slm/form-workflow';
import { inferPlannedAction } from '../slm/inference';
import { analyzePromptTask } from '../slm/task-intent';
import { normalizeHttpUrl } from '../slm/form-input';
import { createDeterministicExecutionPlan, planActions } from '../slm/planner';

import type { ActionEntry } from './App';
import { ExtensionController } from './ExtensionController';

function currentTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

function formatProposal(proposal: ActionProposal): string {
  switch (proposal.type) {
    case 'CLICK': return `CLICK ${proposal.targetId}`;
    case 'TYPE': return `TYPE supplied value into ${proposal.targetId}`;
    case 'SELECT': return `SELECT supplied option in ${proposal.targetId}`;
    case 'SCROLL': return `SCROLL ${proposal.value}`;
    case 'NAVIGATE': return `NAVIGATE ${proposal.url}`;
  }
}


interface ExplicitEmailData {
  recipients: string;
  subject: string;
  message: string;
}

function normalizedFieldName(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function readExplicitEmailData(fields: readonly { field: string; value: string }[]): ExplicitEmailData | null {
  const findValue = (aliases: readonly string[]) => fields.find((entry) => aliases.includes(normalizedFieldName(entry.field)))?.value;
  const recipients = findValue(['to', 'recipient', 'recipients', 'email recipient', 'email recipients', 'send to']);
  const subject = findValue(['subject', 'email subject', 'mail subject']);
  const message = findValue(['message', 'message body', 'body', 'email body', 'mail body', 'content']);
  if (recipients === undefined || subject === undefined || message === undefined) return null;
  return { recipients, subject, message };
}

function looksLikeEmailWorkflow(goal: string, fields: readonly { field: string; value: string }[]): boolean {
  if (/\b(?:email|mail|gmail)\b/i.test(goal)) return true;
  const names = new Set(fields.map((entry) => normalizedFieldName(entry.field)));
  const hasRecipient = ['to', 'recipient', 'recipients', 'email recipient', 'email recipients', 'send to']
    .some((alias) => names.has(alias));
  const hasSubject = ['subject', 'email subject', 'mail subject'].some((alias) => names.has(alias));
  const hasMessage = ['message', 'message body', 'body', 'email body', 'mail body', 'content']
    .some((alias) => names.has(alias));
  return hasRecipient && hasSubject && hasMessage;
}

function hasExplicitSendIntent(goal: string): boolean {
  return /\b(?:send|deliver|transmit)\b/i.test(goal)
    && !/\b(?:do not|don['’]t|without|not)\s+(?:send|deliver|transmit)\b/i.test(goal);
}

function hasExplicitSubmitIntent(goal: string): boolean {
  return /\b(?:submit|save|continue|confirm|register|send)\b/i.test(goal)
    && !/\b(?:do not|don['’]t|without|not)\s+(?:submit|save|continue|confirm|register|send)\b/i.test(goal);
}

function extractPromptUrl(goal: string): string | null {
  const match = goal.match(/https?:\/\/[^\s<>{}[\]"']+/i);
  if (!match) return null;
  return match[0].replace(/[),.;!?]+$/, '');
}

function actionFingerprint(proposal: ActionProposal): string {
  if (proposal.type === 'CLICK') return `CLICK:${proposal.targetId}`;
  if (proposal.type === 'TYPE' || proposal.type === 'SELECT') return `${proposal.type}:${proposal.targetId}:${proposal.value}`;
  if (proposal.type === 'NAVIGATE') return `NAVIGATE:${proposal.url}`;
  return `SCROLL:${proposal.value}`;
}

export function useAgentActions() {
  const modelManager = getLocalModelManager();
  const [entries, setEntries] = useState<ActionEntry[]>([]);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [modelState, setModelState] = useState<LocalModelState>(modelManager.getState());
  const runInProgress = useRef(false);

  useEffect(() => {
    const unsubscribe = modelManager.subscribe(setModelState);
    void modelManager.check();
    return unsubscribe;
  }, [modelManager]);

  const setupModel = useCallback(async () => {
    try {
      await modelManager.prepare();
    } catch (error) {
      console.error('[sidepanel] local model setup failed:', error);
    }
  }, [modelManager]);

  const addEntry = useCallback((entry: Omit<ActionEntry, 'id' | 'time'>, prefix = 'A') => {
    setEntries((previous) => [{
      id: `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      time: currentTime(),
      ...entry,
    }, ...previous]);
  }, []);

  const run = useCallback(async (request: AgentRunRequest) => {
    let workflowFields = [...(request.fields ?? [])];
    let workflowSubmit = request.submit === true;
    let explicitWorkflow = hasExplicitFormFields(workflowFields);
    const normalizedGoal = request.goal.trim()
      || (explicitWorkflow ? `Fill the supplied form fields${workflowSubmit ? ' and submit the form' : ''}` : '');

    if (!normalizedGoal && !request.url?.trim()) {
      setEntries([]);
      setPrompt(null);
      return;
    }

    if (runInProgress.current) {
      addEntry({
        status: 'BLOCKED',
        action: 'RUN ALREADY IN PROGRESS',
        capability: 'CONTEXT',
        note: 'AegisWeb ignored the duplicate click so two workflows cannot modify the same compose window.',
      }, 'W');
      return;
    }
    runInProgress.current = true;
    setBusy(true);
    setPrompt(null);
    const controller = new ExtensionController();
    let currentStage = 'TASK ANALYSIS';

    try {
      currentStage = 'NAVIGATION';
      const requestedUrl = request.url?.trim() || extractPromptUrl(normalizedGoal);
      if (requestedUrl) {
        const url = normalizeHttpUrl(requestedUrl);
        const navigation = await controller.navigateAndWait(url);
        if (!navigation.success) throw new Error(navigation.error);
        addEntry({
          status: 'APPROVED',
          action: `NAVIGATE ${url}`,
          capability: 'NAVIGATE',
          note: 'Opened the explicitly supplied website URL and waited for it to load.',
        });
      }

      if (!explicitWorkflow) {
        currentStage = 'PROMPT ANALYSIS';
        const analysis = await analyzePromptTask(normalizedGoal, controller);
        setPrompt(analysis.prompt);
        addEntry({
          status: analysis.intent.kind === 'BLOCKED' ? 'BLOCKED' : 'APPROVED',
          action: `TASK CONTEXT ${analysis.intent.kind}`,
          capability: 'CONTEXT',
          note: analysis.intent.reason || 'The instruction and live DOM were converted into validated structured task context.',
        }, analysis.intent.kind === 'BLOCKED' ? 'W' : 'A');

        if (analysis.intent.kind === 'BLOCKED') return;

        if (analysis.intent.kind === 'EMAIL') {
          currentStage = 'EMAIL WORKFLOW';
          const send = analysis.intent.submit && hasExplicitSendIntent(normalizedGoal);
          const emailResult = await controller.composeEmail({
            recipients: analysis.intent.recipients,
            subject: analysis.intent.subject,
            message: analysis.intent.message,
            send,
          });
          addEntry({
            status: emailResult.success ? 'APPROVED' : 'BLOCKED',
            action: send ? 'COMPOSE AND SEND EMAIL' : 'COMPOSE EMAIL DRAFT',
            capability: send ? 'CLICK' : 'TYPE',
            note: emailResult.success
              ? send
                ? 'The prompt parser created validated email context; the atomic Gmail executor verified all fields and confirmed Send.'
                : 'The prompt parser created validated email context; the atomic Gmail executor verified the draft and did not send it.'
              : `Prompt-only email workflow failed: ${emailResult.error}`,
          }, emailResult.success ? 'A' : 'W');
          return;
        }

        if (analysis.intent.kind === 'FORM') {
          currentStage = 'FORM CONTEXT';
          workflowFields = analysis.intent.fields;
          workflowSubmit = analysis.intent.submit && hasExplicitSubmitIntent(normalizedGoal);
          explicitWorkflow = hasExplicitFormFields(workflowFields);
          if (!explicitWorkflow) {
            addEntry({
              status: 'BLOCKED',
              action: 'FORM CONTEXT EMPTY',
              capability: 'CONTEXT',
              note: 'No safe field/value mappings could be derived from the instruction and live DOM.',
            }, 'W');
            return;
          }
        }
      }

      if (explicitWorkflow && looksLikeEmailWorkflow(normalizedGoal, workflowFields)) {
        const emailData = readExplicitEmailData(workflowFields);
        if (!emailData) {
          addEntry({
            status: 'BLOCKED',
            action: 'EMAIL DATA INCOMPLETE',
            capability: 'CONTEXT',
            note: 'Email workflows require recipient/to, subject, and message fields. Nothing was sent.',
          }, 'W');
          return;
        }

        const emailResult = await controller.composeEmail({
          ...emailData,
          send: workflowSubmit,
        });
        addEntry({
          status: emailResult.success ? 'APPROVED' : 'BLOCKED',
          action: workflowSubmit ? 'COMPOSE AND SEND EMAIL' : 'COMPOSE EMAIL DRAFT',
          capability: workflowSubmit ? 'CLICK' : 'TYPE',
          note: emailResult.success
            ? workflowSubmit
              ? 'Recipient, subject, and message were verified in one live compose operation; Gmail closed the dialog after Send.'
              : 'Recipient, subject, and message were verified in one live compose operation. The draft was not sent.'
            : `Email workflow failed and was not reported as sent: ${emailResult.error}`,
        }, emailResult.success ? 'A' : 'W');
        return;
      }

      if (explicitWorkflow) {
        currentStage = 'FORM EXECUTION';
        const completedFieldKeys = new Set<string>();
        const maximumSteps = workflowFields.length + 2;
        let hadFieldFailure = false;

        for (let step = 0; step < maximumSteps; step += 1) {
          const snapshot = await controller.extractDOMSnapshot();
          const plan = createDeterministicExecutionPlan(normalizedGoal, snapshot);

          const resolution = resolveNextSuppliedFormField(snapshot, workflowFields, completedFieldKeys);
          if (!resolution) {
            if (workflowSubmit && hadFieldFailure) {
              addEntry({
                status: 'BLOCKED',
                action: 'SEND/SUBMIT NOT EXECUTED',
                capability: 'CLICK',
                note: 'At least one supplied field could not be completed, so the final Send/Submit action was not attempted.',
              }, 'W');
              break;
            }

            if (workflowSubmit) {
              const readiness = analyzeFormSubmissionReadiness(plan.request.snapshot, workflowFields);
              if (!readiness.ready) {
                addEntry({
                  status: 'BLOCKED',
                  action: 'SUBMIT PREFLIGHT BLOCKED',
                  capability: 'CLICK',
                  note: readiness.blockers.join(' '),
                }, 'W');
                break;
              }

              const isMailCompose = /^https:\/\/mail\.google\.com\//i.test(plan.request.snapshot.url)
                || /gmail/i.test(plan.request.snapshot.title);
              if (isMailCompose) {
                const sendResult = await controller.sendComposeEmail();
                addEntry({
                  status: sendResult.success ? 'APPROVED' : 'BLOCKED',
                  action: 'CLICK SEND',
                  capability: 'CLICK',
                  note: sendResult.success
                    ? 'Gmail confirmed the send action by closing the compose dialog.'
                    : `Email was not sent: ${sendResult.error}`,
                }, sendResult.success ? 'A' : 'W');
                break;
              }

              const submitAction = resolveExplicitSubmitAction(plan.request.snapshot);
              if (!submitAction) {
                addEntry({ status: 'BLOCKED', action: 'SUBMIT', capability: 'CLICK', note: 'No enabled submit/continue control was found.' }, 'W');
                break;
              }
              const proposal = createActionProposal(submitAction, plan.request.requestId, plan.request.snapshot.snapshotId);
              const execution = await executeProposalSafely(proposal, {
                ...plan,
                request: { ...plan.request, goal: `${normalizedGoal} submit` },
              }, controller, { confirmFormSubmission: true });
              addEntry({
                status: execution.allowed ? 'APPROVED' : 'BLOCKED',
                action: formatProposal(proposal),
                capability: proposal.type,
                note: execution.allowed ? 'The form commit was explicitly authorized and the page confirmed acceptance.' : `Submission was not confirmed: ${execution.reasonCode}`,
              }, execution.allowed ? 'A' : 'W');
            } else {
              addEntry({
                status: 'APPROVED',
                action: 'SUPPLIED FORM DATA COMPLETE',
                capability: 'CONTEXT',
                note: 'Every supplied field was processed. No unspecified value was generated and the form was not submitted.',
              });
            }
            break;
          }

          completedFieldKeys.add(resolution.fieldKey);
          if (resolution.status !== 'action' || !resolution.action) {
            if (resolution.status === 'blocked' || resolution.status === 'unmatched') hadFieldFailure = true;
            addEntry({
              status: resolution.status === 'satisfied' ? 'APPROVED' : 'BLOCKED',
              action: `FIELD ${resolution.field.field}`,
              capability: 'CONTEXT',
              note: resolution.reason,
            }, resolution.status === 'satisfied' ? 'A' : 'W');
            continue;
          }

          const proposal = createActionProposal(
            resolution.action,
            plan.request.requestId,
            plan.request.snapshot.snapshotId,
          );
          const execution = await executeProposalSafely(proposal, plan, controller);
          if (!execution.allowed) hadFieldFailure = true;
          addEntry({
            status: execution.allowed ? 'APPROVED' : 'BLOCKED',
            action: formatProposal(proposal),
            capability: proposal.type,
            note: execution.allowed
              ? `Matched "${resolution.field.field}" and used exactly the supplied value. Values are not printed in the activity log.`
              : `Field action was blocked: ${execution.reasonCode}`,
          }, execution.allowed ? 'A' : 'W');
        }
        return;
      }

      currentStage = 'MODEL ACTION PLANNING';
      if (modelManager.getState().status !== 'ready') await modelManager.prepare();
      const completedActions: string[] = [];
      const blockedActions: string[] = [];
      const actionAttempts = new Map<string, number>();
      let consecutiveBlockedActions = 0;
      let stoppedBeforeLimit = false;
      const maximumModelSteps = 8;

      for (let step = 0; step < maximumModelSteps; step += 1) {
        const plan = await planActions(normalizedGoal, { controller, completedActions, blockedActions });
        if (plan.status !== 'ready') throw new Error(plan.status === 'blocked' ? plan.domError : 'Enter a task goal.');
        setPrompt(plan.prompt);
        const inference = await inferPlannedAction(plan);
        const fingerprint = actionFingerprint(inference.proposal);
        const attempts = actionAttempts.get(fingerprint) ?? 0;
        const repeatLimit = inference.proposal.type === 'SCROLL' ? 3 : 1;
        if (attempts >= repeatLimit) {
          addEntry({
            status: 'BLOCKED',
            action: 'NO NEW ACTION AVAILABLE',
            capability: 'CONTEXT',
            note: inference.proposal.type === 'SCROLL'
              ? 'The guarded planner reached the repeated-scroll limit and stopped without claiming the task was complete.'
              : 'The model repeated an already attempted action, so the guarded planner stopped without claiming completion.',
          }, 'W');
          stoppedBeforeLimit = true;
          break;
        }
        actionAttempts.set(fingerprint, attempts + 1);
        const execution = await executeProposalSafely(inference.proposal, plan, controller);
        addEntry({
          status: execution.allowed ? 'APPROVED' : 'BLOCKED',
          action: formatProposal(inference.proposal),
          capability: inference.proposal.type,
          note: execution.allowed ? 'Executed after model-contract and security validation.' : `Action was blocked: ${execution.reasonCode}`,
        }, execution.allowed ? 'A' : 'W');

        if (!execution.allowed) {
          blockedActions.push(fingerprint);
          consecutiveBlockedActions += 1;
          if (consecutiveBlockedActions >= 2) {
            addEntry({
              status: 'BLOCKED',
              action: 'PLANNER SAFETY STOP',
              capability: 'CONTEXT',
              note: 'Two consecutive proposals were blocked. The run stopped rather than repeatedly attempting unsafe or invalid actions.',
            }, 'W');
            stoppedBeforeLimit = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }

        consecutiveBlockedActions = 0;
        completedActions.push(fingerprint);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      if (!stoppedBeforeLimit && completedActions.length + blockedActions.length >= maximumModelSteps) {
        addEntry({
          status: 'BLOCKED',
          action: 'MODEL STEP LIMIT REACHED',
          capability: 'CONTEXT',
          note: `The guarded planner stopped after ${maximumModelSteps} actions. Start another run if the page still needs work.`,
        }, 'W');
      }
    } catch (error) {
      console.error('[sidepanel] agent run failed:', error);
      addEntry({
        status: 'BLOCKED',
        action: `${currentStage} FAILED`,
        capability: 'CONTEXT',
        note: error instanceof Error ? error.message : String(error),
      }, 'W');
    } finally {
      runInProgress.current = false;
      setBusy(false);
    }
  }, [addEntry, modelManager]);

  const clear = useCallback(() => {
    setEntries([]);
    setPrompt(null);
  }, []);

  return { entries, prompt, busy, modelState, setupModel, run, clear };
}
