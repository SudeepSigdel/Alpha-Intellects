import { useCallback, useEffect, useState } from 'react';

import type { ActionProposal } from '../contracts/action-schema';
import { createActionProposal } from '../model/action-contract';
import { getLocalModelManager, type LocalModelState } from '../model/local-model-manager';
import { executeProposalSafely } from '../slm/execution';
import { getFormFillCandidates, isFormFillingGoal, resolveFormAction } from '../slm/form-workflow';
import { inferPlannedAction } from '../slm/inference';
import { planActions } from '../slm/planner';

import type { ActionEntry } from './App';

function currentTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

function formatProposal(proposal: ActionProposal): string {
  switch (proposal.type) {
    case 'CLICK':
      return `CLICK ${proposal.targetId}`;
    case 'TYPE':
      return `TYPE "${proposal.value}" into ${proposal.targetId}`;
    case 'SELECT':
      return `SELECT "${proposal.value}" in ${proposal.targetId}`;
    case 'SCROLL':
      return `SCROLL ${proposal.value}`;
    case 'NAVIGATE':
      return `NAVIGATE ${proposal.url}`;
  }
}

function proposalSignature(proposal: ActionProposal): string {
  switch (proposal.type) {
    case 'CLICK':
    case 'TYPE':
    case 'SELECT':
      return `${proposal.type}:${proposal.targetId}`;
    case 'SCROLL':
      return `${proposal.type}:${proposal.value}`;
    case 'NAVIGATE':
      return `${proposal.type}:${proposal.url}`;
  }
}

export function useAgentActions() {
  const modelManager = getLocalModelManager();
  const [entries, setEntries] = useState<ActionEntry[]>([]);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [modelState, setModelState] = useState<LocalModelState>(modelManager.getState());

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

  const run = useCallback(async (goal: string) => {
    const normalizedGoal = goal.trim();
    if (!normalizedGoal) {
      console.log('[sidepanel] empty goal, clearing planner output');
      setEntries([]);
      setPrompt(null);
      return;
    }

    setBusy(true);
    setPrompt(null);

    const completedActions: string[] = [];
    const blockedActions: string[] = [];
    const seenSignatures = new Set<string>();
    const completedTargetIds = new Set<string>();
    const formWorkflow = isFormFillingGoal(normalizedGoal);
    const maxSteps = formWorkflow ? 25 : 1;
    let workflowComplete = false;

    try {
      if (modelManager.getState().status !== 'ready') {
        await modelManager.prepare();
      }

      for (let step = 0; step < maxSteps; step += 1) {
        console.log(`[sidepanel] planning step ${step + 1}/${maxSteps} for goal:`, normalizedGoal);
        const plan = await planActions(normalizedGoal, {
          completedActions,
          blockedActions,
        });

        if (plan.status !== 'ready') {
          const note = plan.status === 'blocked'
            ? plan.domError
            : 'Enter a task goal before building an inference prompt.';
          setEntries((previous) => [
            {
              id: `W-${Date.now()}-${step}`,
              time: currentTime(),
              status: 'BLOCKED',
              action: 'DOM CONTEXT',
              capability: 'CONTEXT',
              note,
            },
            ...previous,
          ]);
          break;
        }

        setPrompt(plan.prompt);

        const formCandidates = formWorkflow
          ? getFormFillCandidates(plan.request.snapshot, completedTargetIds)
          : [];
        if (formWorkflow && formCandidates.length === 0) {
          workflowComplete = true;
          setEntries((previous) => [
            {
              id: `A-${Date.now()}-${step}`,
              time: currentTime(),
              status: 'APPROVED',
              action: 'FORM FIELDS COMPLETE',
              capability: 'CONTEXT',
              note: 'All eligible non-sensitive form controls are filled. Password, file, consent, and submit controls remain user-controlled.',
            },
            ...previous,
          ]);
          break;
        }

        let proposal: ActionProposal;
        let inferenceLatencyMs: number | undefined;
        let resolutionNote = '';

        try {
          const inference = await inferPlannedAction(plan);
          inferenceLatencyMs = inference.latencyMs;
          proposal = inference.proposal;

          if (formWorkflow) {
            const resolution = resolveFormAction(inference.modelAction, plan.request.snapshot, completedTargetIds);
            if (!resolution.action) {
              workflowComplete = true;
              break;
            }

            proposal = createActionProposal(
              resolution.action,
              plan.request.requestId,
              plan.request.snapshot.snapshotId,
            );
            resolutionNote = resolution.source === 'fallback' ? ` · Planner guard: ${resolution.reason}` : '';
            if (resolution.source === 'fallback') {
              console.log('[sidepanel] replaced non-progressing form proposal:', {
                modelAction: inference.modelAction,
                replacement: resolution.action,
                reason: resolution.reason,
              });
            }
          }
        } catch (error) {
          if (!formWorkflow || !formCandidates[0]) throw error;

          proposal = createActionProposal(
            formCandidates[0],
            plan.request.requestId,
            plan.request.snapshot.snapshotId,
          );
          const message = error instanceof Error ? error.message : String(error);
          resolutionNote = ` · Planner guard recovered from local-model output failure: ${message}`;
          console.log('[sidepanel] local model failed during a form step; using guarded fallback:', {
            error,
            replacement: formCandidates[0],
          });
        }

        const signature = proposalSignature(proposal);

        if (seenSignatures.has(signature)) {
          setEntries((previous) => [
            {
              id: `W-${Date.now()}-${step}`,
              time: currentTime(),
              status: 'BLOCKED',
              action: formatProposal(proposal),
              capability: proposal.type,
              note: 'Stopped because the model repeated an action that was already attempted.',
            },
            ...previous,
          ]);
          break;
        }
        seenSignatures.add(signature);

        const execution = await executeProposalSafely(proposal, plan);
        const formattedAction = formatProposal(proposal);

        if (!execution.allowed) {
          blockedActions.push(`${formattedAction} — blocked: ${execution.reasonCode}`);
          setEntries((previous) => [
            {
              id: `W-${Date.now()}-${step}`,
              time: currentTime(),
              status: 'BLOCKED',
              action: formattedAction,
              capability: proposal.type,
              note: `Security blocked this proposal: ${execution.reasonCode}`,
            },
            ...previous,
          ]);

          // For form workflows, let the model choose another safe field after a
          // sensitive or commit action is blocked. Single-step goals stop here.
          if (maxSteps === 1) break;
          continue;
        }

        completedActions.push(formattedAction);
        if ('targetId' in proposal) completedTargetIds.add(proposal.targetId);
        setEntries((previous) => [
          {
            id: `A-${Date.now()}-${step}`,
            time: currentTime(),
            status: 'APPROVED',
            action: formattedAction,
            capability: proposal.type,
            note: `Executed after contract and security validation · snapshot ${proposal.snapshotId}${
              inferenceLatencyMs === undefined ? '' : ` · ${Math.round(inferenceLatencyMs)} ms inference`
            }${resolutionNote}`,
          },
          ...previous,
        ]);
      }

      if (!workflowComplete && completedActions.length === 0 && blockedActions.length === 0) {
        setEntries((previous) => [
          {
            id: `W-${Date.now()}`,
            time: currentTime(),
            status: 'BLOCKED',
            action: 'NO ACTION EXECUTED',
            capability: 'CONTEXT',
            note: 'The model did not produce an executable action.',
          },
          ...previous,
        ]);
      }
    } catch (error) {
      const note = error instanceof Error ? error.message : 'Unknown planning or model inference failure';
      console.log('[sidepanel] planning, inference, or execution threw an error:', error);
      setEntries((previous) => [
        {
          id: `W-${Date.now()}`,
          time: currentTime(),
          status: 'BLOCKED',
          action: 'AGENT RUN',
          capability: 'CONTEXT',
          note,
        },
        ...previous,
      ]);
    } finally {
      setBusy(false);
    }
  }, [modelManager]);

  const clear = useCallback(() => {
    setEntries([]);
    setPrompt(null);
  }, []);

  return { entries, prompt, busy, modelState, setupModel, run, clear };
}
