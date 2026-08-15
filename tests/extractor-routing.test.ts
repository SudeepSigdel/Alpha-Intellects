import { describe, expect, test } from 'vitest';

import { classifyPromptMode, type PromptMode } from '../src/content/extraction-router';

/**
 * End-to-end prompt routing: classify the raw prompt deterministically without
 * any SLM or DOM input. This is the exact decision used by
 * src/sidepanel/useAgentActions.ts to choose the content-display branch.
 */
function routePrompt(goal: string): PromptMode {
  return classifyPromptMode(goal);
}

const routeAll = (goals: string[]): [string, PromptMode][] =>
  goals.map((goal) => [goal, routePrompt(goal)]);

describe('prompt-to-mode routing', () => {
  test('action-oriented prompts route to ELEMENTS', () => {
    const actionPrompts = [
      'Click the submit button on this form',
      'Fill in my email and password',
      'Find the login field and type my username',
      'Select the option and click submit',
      'Compose and send an email to test@example.com',
    ];
    for (const [goal, mode] of routeAll(actionPrompts)) {
      expect(mode, goal).toBe('ELEMENTS');
    }
  });

  test('reading and summarization prompts route to CONTENT', () => {
    const readingPrompts = [
      'Summarize this article',
      'Extract the main text from this page',
      'Read the page and give me the key points',
      'Compare the headings and table contents',
      'What is this page about?',
    ];
    for (const [goal, mode] of routeAll(readingPrompts)) {
      expect(mode, goal).toBe('CONTENT');
    }
  });

  test('vague prompts fall back to CONTENT', () => {
    const vaguePrompts = [
      'Help me with this page',
      'What is on this page?',
      'Tell me about this document',
      'Show me the content',
    ];
    for (const [goal, mode] of routeAll(vaguePrompts)) {
      expect(mode, goal).toBe('CONTENT');
    }
  });

  test('content words alone never route a clear action to CONTENT', () => {
    // "read" and "click" both appear, but the imperative action wins.
    const actionPrompts = [
      'Click the submit button next to the main text',
      'Fill in my email and password and click submit',
      'Find the login field and type my username',
    ];
    for (const [goal, mode] of routeAll(actionPrompts)) {
      expect(mode, goal).toBe('ELEMENTS');
    }
  });

  test('the decision is deterministic and independent of DOM state', () => {
    for (const goal of ['Summarize this article', 'Click the submit button']) {
      const first = classifyPromptMode(goal);
      const second = classifyPromptMode(goal);
      expect(first).toBe(second);
    }
  });
});

describe('negative cases', () => {
  test('random unrelated words do not cause a wrong route', () => {
    expect(routePrompt('blorptastic quizzle the womble on thursday afternoon')).toBe('CONTENT');
  });

  test('content keywords in a clearly imperative action do not override it', () => {
    expect(routePrompt('Click the submit button next to the main text')).toBe('ELEMENTS');
  });
});

describe('routing decision representation', () => {
  test('classifyPromptMode returns the documented mode enum', () => {
    expect(classifyPromptMode('Click the submit button')).toBe('ELEMENTS');
    expect(classifyPromptMode('Summarize this article')).toBe('CONTENT');
  });
});
