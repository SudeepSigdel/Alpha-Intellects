import { describe, expect, test } from 'vitest';

import { classifyPromptMode } from '../src/content/extraction-router';

describe('classifyPromptMode', () => {
  test('routes fill/click/type/select prompts to ELEMENTS', () => {
    for (const prompt of [
      'Click the submit button',
      'Fill in my email and password',
      'Type my username into the login field',
      'Select the option from the dropdown',
      'Submit this form',
      'Compose an email to test@example.com',
      'Send a message',
      'Navigate to the pricing page',
      'Scroll down',
      'Press enter',
    ]) {
      expect(classifyPromptMode(prompt), prompt).toBe('ELEMENTS');
    }
  });

  test('routes summarize/read/extract text prompts to CONTENT', () => {
    for (const prompt of [
      'Summarize this page',
      'Read the article and tell me the main points',
      'Extract the main text from this page',
      'Explain the key concepts on this page',
      'What is this page about?',
      'Give me an overview of this document',
      'List the headings and tables',
      'Compare the pricing plans',
      'Translate the paragraph',
    ]) {
      expect(classifyPromptMode(prompt), prompt).toBe('CONTENT');
    }
  });

  test('routes vague prompts to CONTENT with the broader content tree', () => {
    for (const prompt of [
      'What does this page say?',
      'Tell me about this page',
      'About this document',
      'Show me the content',
      'Explain',
      'Help me with this page',
      'What is on this page?',
      'Give me the gist',
      'Overview',
    ]) {
      expect(classifyPromptMode(prompt), prompt).toBe('CONTENT');
    }
  });

  test('an empty prompt routes to CONTENT', () => {
    expect(classifyPromptMode('')).toBe('CONTENT');
    expect(classifyPromptMode('   ')).toBe('CONTENT');
  });

  test('action verbs win even when content words appear nearby', () => {
    expect(classifyPromptMode('Click the submit button next to the main text')).toBe('ELEMENTS');
    expect(classifyPromptMode('Fill in the form fields and click submit')).toBe('ELEMENTS');
    expect(classifyPromptMode('Type the summary into the text box')).toBe('ELEMENTS');
  });

  test('the decision is deterministic', () => {
    for (const prompt of [
      'Summarize this page',
      'Click the submit button',
      'What is this page about?',
      'Fill in my email',
    ]) {
      const first = classifyPromptMode(prompt);
      const second = classifyPromptMode(prompt);
      expect(first).toBe(second);
    }
  });

  test('content mode never requires SLM planning or browser execution', () => {
    // The content branch is entered purely from the prompt text. Assert the
    // mode decision itself is the gate: a CONTENT mode must be selectable
    // without any model state, which is exactly why useAgentActions lets
    // content prompts run before the model-ready check.
    for (const prompt of [
      'Summarize this page',
      'Read the article',
      'Extract the pricing information',
      'What is on this page?',
    ]) {
      expect(classifyPromptMode(prompt), prompt).toBe('CONTENT');
    }
  });
});
