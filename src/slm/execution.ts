import type { ActionProposal } from '../contracts/action-schema';
import { taskContextToPolicy } from '../contracts/capability-schema';
import type { DOMElement, DOMSnapshot } from '../contracts/dom-schema';
import type { BrowserActionResult } from '../browser/types';
import { authorizeAction } from '../security/capability-gate';
import { validateAction } from '../security/action-validator';
import type { SecurityTarget } from '../security/security-types';
import { ExtensionController } from '../sidepanel/ExtensionController';
import type { ReadyPlanningResult } from './planner';

export interface ProposalExecutionResult {
  allowed: boolean;
  reasonCode: string;
  result?: BrowserActionResult;
}

function toSecurityTarget(element: DOMElement): SecurityTarget {
  let kind: SecurityTarget['kind'] = 'other';

  if (element.tag === 'textarea' || element.type === 'contenteditable' || (element.role === 'textbox' && element.tag !== 'input')) {
    kind = 'textarea';
  } else if (element.tag === 'select' || element.role === 'listbox' || (element.role === 'combobox' && element.tag !== 'input')) {
    kind = 'select';
  } else if (element.tag === 'button' || element.role === 'button') {
    kind = 'button';
  } else if (element.role === 'radio' || element.role === 'checkbox') {
    kind = 'other';
  } else if (element.tag === 'a') {
    kind = 'link';
  } else if (element.tag === 'input') {
    const description = [element.type, element.label, element.ariaLabel, element.name, element.placeholder, element.autocomplete]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    const sensitiveText = /\b(?:password|passcode|pin|otp|one time|credit card|debit card|bank|routing|ssn|social security|passport|license|secret|token|api key)\b/.test(description);
    const fileText = /\b(?:file|upload|attachment)\b/.test(description);
    if (element.type === 'password' || sensitiveText) kind = 'password-input';
    else if (element.type === 'file' || fileText) kind = 'file-input';
    else if (element.type === 'checkbox' || element.type === 'radio') kind = 'other';
    else kind = 'text-input';
  }

  return {
    id: element.id,
    kind,
    disabled: element.disabled === true,
  };
}

export function buildAuthorizationTargets(snapshot: DOMSnapshot): readonly SecurityTarget[] {
  return snapshot.elements.map(toSecurityTarget);
}

export type ProposalExecutionEventStage =
  | 'ACTION_VALIDATED'
  | 'ACTION_REJECTED'
  | 'AUTHORIZATION_ALLOWED'
  | 'AUTHORIZATION_DENIED'
  | 'EXECUTION_STARTED'
  | 'EXECUTION_SUCCEEDED'
  | 'EXECUTION_FAILED';

export interface ProposalExecutionEvent {
  stage: ProposalExecutionEventStage;
  actionType: ActionProposal['type'];
  targetId?: string;
  reasonCode?: string;
}

export interface ProposalExecutionOptions {
  confirmFormSubmission?: boolean;
  onEvent?: (event: ProposalExecutionEvent) => void;
}

function emitExecutionEvent(options: ProposalExecutionOptions, event: ProposalExecutionEvent): void {
  try { options.onEvent?.(event); } catch { /* Tracing cannot affect execution. */ }
}

function snapshotFingerprint(snapshot: DOMSnapshot): string {
  return JSON.stringify({
    url: snapshot.url,
    title: snapshot.title,
    elements: snapshot.elements,
  });
}

export async function executeProposalSafely(
  proposal: ActionProposal,
  plan: ReadyPlanningResult,
  controller: ExtensionController = new ExtensionController(),
  options: ProposalExecutionOptions = {},
): Promise<ProposalExecutionResult> {
  if (proposal.type === 'CLICK') {
    const target = plan.request.snapshot.elements.find((element) => element.id === proposal.targetId);
    const targetDescription = [target?.text, target?.label, target?.ariaLabel].filter(Boolean).join(' ');
    const goalRequestsCommit = /\b(submit|send|confirm|purchase|buy|pay|place order)\b/i.test(plan.request.goal);
    if (/\b(submit|send|confirm|purchase|buy|pay|place order)\b/i.test(targetDescription) && !goalRequestsCommit) {
      emitExecutionEvent(options, { stage: 'ACTION_REJECTED', actionType: proposal.type, targetId: proposal.targetId, reasonCode: 'EXPLICIT_CONFIRMATION_REQUIRED' });
      return { allowed: false, reasonCode: 'EXPLICIT_CONFIRMATION_REQUIRED' };
    }
  }

  const validation = validateAction(proposal);
  if (!validation.ok) {
    emitExecutionEvent(options, { stage: 'ACTION_REJECTED', actionType: proposal.type, reasonCode: validation.reasonCode });
    return { allowed: false, reasonCode: validation.reasonCode };
  }
  emitExecutionEvent(options, {
    stage: 'ACTION_VALIDATED', actionType: validation.action.type,
    ...('targetId' in validation.action ? { targetId: validation.action.targetId } : {}),
  });

  let liveSnapshot: DOMSnapshot;
  try {
    liveSnapshot = await controller.extractDOMSnapshot();
  } catch {
    emitExecutionEvent(options, {
      stage: 'ACTION_REJECTED',
      actionType: validation.action.type,
      ...('targetId' in validation.action ? { targetId: validation.action.targetId } : {}),
      reasonCode: 'DOM_EXTRACTION_FAILED',
    });
    return { allowed: false, reasonCode: 'DOM_EXTRACTION_FAILED' };
  }

  if (snapshotFingerprint(liveSnapshot) !== snapshotFingerprint(plan.request.snapshot)) {
    emitExecutionEvent(options, {
      stage: 'ACTION_REJECTED',
      actionType: validation.action.type,
      ...('targetId' in validation.action ? { targetId: validation.action.targetId } : {}),
      reasonCode: 'STALE_SNAPSHOT',
    });
    return { allowed: false, reasonCode: 'STALE_SNAPSHOT' };
  }

  const decision = authorizeAction(
    validation.action,
    {
      currentSnapshotId: plan.request.snapshot.snapshotId,
      targets: buildAuthorizationTargets(plan.request.snapshot),
    },
    taskContextToPolicy(plan.request.taskContext ?? {}),
  );

  if (!decision.allowed) {
    emitExecutionEvent(options, {
      stage: 'AUTHORIZATION_DENIED', actionType: validation.action.type,
      ...('targetId' in validation.action ? { targetId: validation.action.targetId } : {}),
      reasonCode: decision.reasonCode,
    });
    return { allowed: false, reasonCode: decision.reasonCode };
  }
  emitExecutionEvent(options, {
    stage: 'AUTHORIZATION_ALLOWED', actionType: decision.action.type,
    ...('targetId' in decision.action ? { targetId: decision.action.targetId } : {}),
    reasonCode: decision.reasonCode,
  });
  emitExecutionEvent(options, {
    stage: 'EXECUTION_STARTED', actionType: decision.action.type,
    ...('targetId' in decision.action ? { targetId: decision.action.targetId } : {}),
  });

  let result: BrowserActionResult;
  switch (decision.action.type) {
    case 'CLICK':
      result = options.confirmFormSubmission
        ? await controller.submitForm(decision.action.targetId)
        : await controller.click(decision.action.targetId);
      break;
    case 'TYPE':
      result = await controller.type(decision.action.targetId, decision.action.value);
      break;
    case 'SELECT':
      result = await controller.select(decision.action.targetId, decision.action.value);
      break;
    case 'SCROLL':
      result = await controller.scroll(decision.action.value);
      break;
    case 'NAVIGATE':
      result = await controller.navigateAndWait(decision.action.url);
      break;
  }

  emitExecutionEvent(options, {
    stage: result.success ? 'EXECUTION_SUCCEEDED' : 'EXECUTION_FAILED',
    actionType: decision.action.type,
    ...('targetId' in decision.action ? { targetId: decision.action.targetId } : {}),
    reasonCode: result.success ? 'ALLOWED' : result.error,
  });
  return {
    allowed: result.success,
    reasonCode: result.success ? 'ALLOWED' : result.error,
    result,
  };
}
