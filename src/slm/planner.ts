import type { BrowserAction } from '../browser/types';
import { domSnapshotToContext } from '../model/DOMContextAdapter';
import { ExtensionController } from '../sidepanel/ExtensionController';

export type AgentAction = BrowserAction & {
  reasoning: string;
};

export interface PlanningResult {
  actions: AgentAction[];
  domError: string | null;
}

export async function planActions(goal: string): Promise<PlanningResult> {
  console.log('[planner] received goal:', goal);

  const normalized = goal.trim();

  if (!normalized) {
    console.log('[planner] goal is empty, returning no actions');
    return { actions: [], domError: null };
  }

  let domError: string | null = null;
  try {
    const controller = new ExtensionController();
    const snapshot = await controller.extractDOMSnapshot();
    console.log('[planner] extracted DOM snapshot:', snapshot);
    console.log('[planner] DOM context:\n' + domSnapshotToContext(snapshot));
  } catch (error) {
    domError = error instanceof Error ? error.message : 'Unknown DOM extraction failure';
    console.log('[planner] DOM extraction failed:', domError);
  }

  const actions: AgentAction[] = [
    {
      action: 'TYPE',
      target: 'test-name',
      value: 'Codefest Nepal',
      reasoning: 'fill the test-name field',
    },
    {
      action: 'TYPE',
      target: 'test-email',
      value: 'codefest@example.com',
      reasoning: 'fill the test-email field',
    },
    {
      action: 'SELECT',
      target: 'test-country',
      value: 'Nepal',
      reasoning: 'fill the test-country field',
    },
    {
      action: 'CLICK',
      target: 'test-button',
      reasoning: 'press the submit button',
    },
  ];

  console.log('[planner] planned actions:', actions);
  return { actions, domError };
}
