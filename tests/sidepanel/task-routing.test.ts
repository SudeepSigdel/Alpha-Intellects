import { describe, expect, test } from 'vitest';

import { routeAgentTask } from '../../src/sidepanel/task-routing';

describe('routeAgentTask', () => {
  const contentCases = [
    ['Summarize this page.', 'SUMMARIZE'],
    ['  SUMMARIZE   THIS   PAGE  ', 'SUMMARIZE'],
    ['What does this page say about refunds?', 'ANSWER_FROM_PAGE'],
    ['Find where the page discusses cancellation.', 'FIND_CONTENT'],
    ['What are the eligibility requirements?', 'ANSWER_FROM_PAGE'],
    ['Tell me about the shipping policy.', 'ANSWER_FROM_PAGE'],
    ['Find the refund policy.', 'FIND_CONTENT'],
  ] as const;

  test.each(contentCases)('routes content task %s to the content subsystem', (goal, expectedTask) => {
    const route = routeAgentTask(goal);

    expect(route.mode).toBe('CONTENT_ONLY');
    expect(route.retrievalTask).toBe(expectedTask);
    expect(route.browserGoal).toBe('');
  });

  const browserCases = [
    'Click the login button.',
    'Open the settings menu.',
    'Fill in the search box with cats.',
    'Navigate to the pricing page.',
    '  CLICK the continue button  ',
  ] as const;

  test.each(browserCases)('routes browser action %s to the browser pipeline', (goal) => {
    const route = routeAgentTask(goal);

    expect(route.mode).toBe('BROWSER_ACTION');
    expect(route.retrievalTask).toBeNull();
    expect(route.decisionQuery).toBeNull();
    expect(route.browserGoal.trim().length).toBeGreaterThan(0);
  });

  const mixedCases = [
    'Find the refund policy and open the section that explains it.',
    'Tell me the price of the premium plan and then open the pricing page.',
    'Find the cancellation policy and click the relevant link.',
    'Read the shipping policy and navigate to the returns page.',
    'Find the cheapest option and select it.',
    'Find the login button.',
    'What does this page say about refunds, then click the refund link.',
  ] as const;

  test.each(mixedCases)('routes mixed task %s through both pipelines', (goal) => {
    const route = routeAgentTask(goal);

    expect(route.mode).toBe('MIXED');
    expect(route.retrievalTask).not.toBeNull();
    expect(route.retrievalQuery.trim().length).toBeGreaterThan(0);
    expect(route.browserGoal.trim().length).toBeGreaterThan(0);
  });

  test('keeps misleading informational wording in the content pipeline', () => {
    const route = routeAgentTask('What does this page say about the login button?');

    expect(route.mode).toBe('CONTENT_ONLY');
    expect(route.retrievalTask).toBe('ANSWER_FROM_PAGE');
  });
});
