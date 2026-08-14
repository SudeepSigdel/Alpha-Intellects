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

  if (element.tag === 'textarea') {
    kind = 'textarea';
  } else if (element.tag === 'select') {
    kind = 'select';
  } else if (element.tag === 'button') {
    kind = 'button';
  } else if (element.tag === 'a') {
    kind = 'link';
  } else if (element.tag === 'input') {
    if (element.type === 'password') kind = 'password-input';
    else if (element.type === 'file') kind = 'file-input';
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

export async function executeProposalSafely(
  proposal: ActionProposal,
  plan: ReadyPlanningResult,
  controller: ExtensionController = new ExtensionController(),
): Promise<ProposalExecutionResult> {
  if (proposal.type === 'CLICK') {
    const target = plan.request.snapshot.elements.find((element) => element.id === proposal.targetId);
    const targetDescription = [target?.text, target?.label, target?.ariaLabel].filter(Boolean).join(' ');
    const goalRequestsCommit = /\b(submit|send|confirm|purchase|buy|pay|place order)\b/i.test(plan.request.goal);
    if (/\b(submit|send|confirm|purchase|buy|pay|place order)\b/i.test(targetDescription) && !goalRequestsCommit) {
      return { allowed: false, reasonCode: 'EXPLICIT_CONFIRMATION_REQUIRED' };
    }
  }

  const validation = validateAction(proposal);
  if (!validation.ok) {
    return { allowed: false, reasonCode: validation.reasonCode };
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
    return { allowed: false, reasonCode: decision.reasonCode };
  }

  let result: BrowserActionResult;
  switch (decision.action.type) {
    case 'CLICK':
      result = await controller.click(decision.action.targetId);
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
      result = await controller.navigate(decision.action.url);
      break;
  }

  return {
    allowed: result.success,
    reasonCode: result.success ? 'ALLOWED' : result.error,
    result,
  };
}
