import type { BrowserAction } from '../browser/types';

export type AgentAction = BrowserAction & {
  reasoning: string;
};

export async function planActions(goal: string): Promise<AgentAction[]> {
  console.log('[planner] received goal:', goal);

  const normalized = goal.trim();

  if (!normalized) {
    console.log('[planner] goal is empty, returning no actions');
    return [];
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
  return actions;
}
