import { describe, expect, test } from 'vitest';

import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import { getFormFillCandidates, isFormFillingGoal, resolveFormAction } from '../../src/slm/form-workflow';

const snapshot: DOMSnapshot = {
  snapshotId: 's1',
  url: 'https://example.test/form',
  title: 'Form',
  elements: [
    { id: 'e1', tag: 'input', type: 'text', label: 'Name' },
    { id: 'e2', tag: 'input', type: 'email', label: 'Email' },
    { id: 'e3', tag: 'input', type: 'password', label: 'Password' },
    { id: 'e4', tag: 'textarea', label: 'Notes' },
    {
      id: 'e5',
      tag: 'select',
      label: 'Country',
      options: [
        { value: '', text: 'Choose', selected: true },
        { value: 'NP', text: 'Nepal' },
      ],
    },
    { id: 'e6', tag: 'input', type: 'checkbox', label: 'Accept the terms', checked: false },
    { id: 'e7', tag: 'button', text: 'Submit' },
  ],
};

describe('form workflow', () => {
  test('recognizes common form filling goals', () => {
    expect(isFormFillingGoal('fill out this form')).toBe(true);
    expect(isFormFillingGoal('complete the application form')).toBe(true);
    expect(isFormFillingGoal('open the help page')).toBe(false);
  });

  test('builds actions only for unfilled, non-sensitive, non-consent controls', () => {
    expect(getFormFillCandidates(snapshot)).toEqual([
      { type: 'TYPE', targetId: 'e1', value: 'Alex Morgan' },
      { type: 'TYPE', targetId: 'e2', value: 'alex.morgan@example.com' },
      { type: 'TYPE', targetId: 'e4', value: 'This is a sample note.' },
      { type: 'SELECT', targetId: 'e5', value: 'NP' },
    ]);
  });

  test('replaces a same-page navigation proposal with a progressing form action', () => {
    expect(resolveFormAction(
      { type: 'NAVIGATE', url: 'https://example.test/form#submit' },
      snapshot,
    )).toMatchObject({
      source: 'fallback',
      action: { type: 'TYPE', targetId: 'e1', value: 'Alex Morgan' },
    });
  });

  test('accepts a model action targeting an eligible unfilled control', () => {
    expect(resolveFormAction(
      { type: 'TYPE', targetId: 'e2', value: 'person@example.com' },
      snapshot,
    )).toMatchObject({
      source: 'model',
      action: { type: 'TYPE', targetId: 'e2', value: 'person@example.com' },
    });
  });

  test('does not repeat completed targets', () => {
    const completed = new Set(['e1', 'e2', 'e4']);
    expect(getFormFillCandidates(snapshot, completed)).toEqual([
      { type: 'SELECT', targetId: 'e5', value: 'NP' },
    ]);
  });
});
