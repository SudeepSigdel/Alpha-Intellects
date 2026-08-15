import { describe, expect, test } from 'vitest';

import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import {
  hasExplicitFormFields,
  isSuppliedFormFieldRetained,
  resolveExplicitSubmitAction,
  resolveNextSuppliedFormField,
  resolveSuppliedFormField,
} from '../../src/slm/form-workflow';

const snapshot: DOMSnapshot = {
  snapshotId: 's1',
  url: 'https://example.test/form',
  title: 'Form',
  elements: [
    { id: 'e1', tag: 'input', type: 'text', label: 'Full name', name: 'full_name' },
    { id: 'e2', tag: 'input', type: 'email', label: 'Email address', name: 'email' },
    { id: 'e3', tag: 'input', type: 'password', label: 'Password' },
    { id: 'e4', tag: 'textarea', label: 'Notes' },
    {
      id: 'e5',
      tag: 'select',
      label: 'Country',
      options: [
        { value: '', text: 'Choose', selected: true },
        { value: 'NP', text: 'Nepal' },
        { value: 'IN', text: 'India' },
      ],
    },
    { id: 'e6', tag: 'input', type: 'checkbox', label: 'Accept the terms', checked: false },
    { id: 'e7', tag: 'input', type: 'radio', label: 'Email', name: 'contact_method', checked: true },
    { id: 'e8', tag: 'input', type: 'radio', label: 'Phone', name: 'contact_method', checked: false },
    { id: 'e9', tag: 'button', text: 'Submit' },
  ],
};

describe('explicit form workflow', () => {
  test('uses the exact supplied text instead of generating a default', () => {
    expect(resolveSuppliedFormField(snapshot, { field: 'Full name', value: 'Bipin Paudel' }, 0)).toMatchObject({
      status: 'action',
      action: { type: 'TYPE', targetId: 'e1', value: 'Bipin Paudel' },
    });
  });

  test('matches fields by semantic name and select options by visible text', () => {
    expect(resolveSuppliedFormField(snapshot, { field: 'email', value: 'bipin@example.com' }, 0)).toMatchObject({
      action: { type: 'TYPE', targetId: 'e2', value: 'bipin@example.com' },
    });
    expect(resolveSuppliedFormField(snapshot, { field: 'Country', value: 'Nepal' }, 1)).toMatchObject({
      action: { type: 'SELECT', targetId: 'e5', value: 'NP' },
    });
  });

  test('matches exact semantic ids as aliases for visible controls', () => {
    expect(resolveSuppliedFormField(snapshot, { field: 'e4', value: 'Write details here' }, 0)).toMatchObject({
      action: { type: 'TYPE', targetId: 'e4', value: 'Write details here' },
    });
  });

  test('supports explicit checkbox and radio choices', () => {
    expect(resolveSuppliedFormField(snapshot, { field: 'Accept the terms', value: 'true' }, 0)).toMatchObject({
      action: { type: 'CLICK', targetId: 'e6' },
    });
    expect(resolveSuppliedFormField(snapshot, { field: 'contact method', value: 'Phone' }, 1)).toMatchObject({
      action: { type: 'CLICK', targetId: 'e8' },
    });
  });

  test('does not automatically type sensitive values', () => {
    const result = resolveSuppliedFormField(snapshot, { field: 'Password', value: 'secret' }, 0);
    expect(result.status).toBe('blocked');
    expect(result.action).toBeUndefined();
  });

  test('overwrites an existing non-sensitive value only when the user supplied a replacement', () => {
    const filledSnapshot: DOMSnapshot = {
      ...snapshot,
      elements: snapshot.elements.map((element) => element.id === 'e1' ? { ...element, hasValue: true } : element),
    };
    expect(resolveSuppliedFormField(filledSnapshot, { field: 'Full name', value: 'Different Person' }, 0)).toMatchObject({
      status: 'action',
      action: { type: 'TYPE', targetId: 'e1', value: 'Different Person' },
    });
  });

  test('reports unmatched fields and invalid options instead of guessing', () => {
    expect(resolveSuppliedFormField(snapshot, { field: 'Unknown field', value: 'anything' }, 0).status).toBe('unmatched');
    expect(resolveSuppliedFormField(snapshot, { field: 'Country', value: 'Canada' }, 0)).toMatchObject({ status: 'unmatched' });
  });

  test('rejects a partial retained text value even though the field is non-empty', () => {
    const expected = 'Hello, this is the complete workshop request message.';
    const partialSnapshot: DOMSnapshot = {
      ...snapshot,
      elements: snapshot.elements.map((element) => element.id === 'e4'
        ? { ...element, hasValue: true, valueLength: 'Hi [Name],'.length }
        : element),
    };
    const completeSnapshot: DOMSnapshot = {
      ...snapshot,
      elements: snapshot.elements.map((element) => element.id === 'e4'
        ? { ...element, hasValue: true, valueLength: expected.length }
        : element),
    };

    expect(isSuppliedFormFieldRetained(partialSnapshot, { field: 'Notes', value: expected })).toBe(false);
    expect(isSuppliedFormFieldRetained(completeSnapshot, { field: 'Notes', value: expected })).toBe(true);
  });

  test('moves through supplied fields in order without generating additional actions', () => {
    const fields = [
      { field: 'Full name', value: 'One Person' },
      { field: 'Email address', value: 'one@example.com' },
    ];
    const first = resolveNextSuppliedFormField(snapshot, fields, new Set());
    expect(first?.action).toMatchObject({ targetId: 'e1', value: 'One Person' });
    const second = resolveNextSuppliedFormField(snapshot, fields, new Set([first!.fieldKey]));
    expect(second?.action).toMatchObject({ targetId: 'e2', value: 'one@example.com' });
  });

  test('supports Google Forms-style custom radios, password-labelled text questions, and custom submit buttons', () => {
    const googleSnapshot: DOMSnapshot = {
      snapshotId: 'g1',
      url: 'https://docs.google.com/forms/example',
      title: 'Google form',
      elements: [
        { id: 'e1', tag: 'input', role: 'textbox', type: 'text', label: 'password' },
        { id: 'e2', tag: 'div', role: 'radio', type: 'radio', text: 'Option 1', ariaLabel: 'Option 1', checked: false },
        { id: 'e3', tag: 'div', role: 'button', text: 'Submit' },
      ],
    };

    expect(resolveSuppliedFormField(googleSnapshot, { field: 'password', value: 'bipin123' }, 0)).toMatchObject({
      status: 'blocked',
      targetId: 'e1',
    });
    expect(resolveSuppliedFormField(googleSnapshot, { field: 'select option', value: 'Option 1' }, 1)).toMatchObject({
      status: 'action',
      action: { type: 'CLICK', targetId: 'e2' },
    });
    expect(resolveExplicitSubmitAction(googleSnapshot)).toEqual({ type: 'CLICK', targetId: 'e3' });
  });

  test('finds submit only as a separate explicit operation', () => {
    expect(resolveExplicitSubmitAction(snapshot)).toEqual({ type: 'CLICK', targetId: 'e9' });
  });

  test('distinguishes an explicit workflow from an empty field list', () => {
    expect(hasExplicitFormFields([{ field: 'Name', value: 'A' }])).toBe(true);
    expect(hasExplicitFormFields([])).toBe(false);
  });
});

describe('form submission readiness', () => {
  test('blocks commit when a required sensitive field remains empty', async () => {
    const { analyzeFormSubmissionReadiness } = await import('../../src/slm/form-workflow');
    const readiness = analyzeFormSubmissionReadiness({
      snapshotId: 's-required',
      url: 'https://example.test/form',
      title: 'Required form',
      elements: [
        { id: 'e1', tag: 'input', label: 'Name', type: 'text', required: true, hasValue: true },
        { id: 'e2', tag: 'input', label: 'Password', type: 'password', required: true },
        { id: 'e3', tag: 'button', text: 'Submit' },
      ],
    }, [{ field: 'Name', value: 'Test User' }]);

    expect(readiness.ready).toBe(false);
    expect(readiness.blockers).toContain('Required sensitive field "password" cannot be filled automatically.');
  });

  test('blocks commit when a required ordinary field has no prompt value', async () => {
    const { analyzeFormSubmissionReadiness } = await import('../../src/slm/form-workflow');
    const readiness = analyzeFormSubmissionReadiness({
      snapshotId: 's-required-2',
      url: 'https://example.test/form',
      title: 'Required form',
      elements: [{ id: 'e1', tag: 'input', label: 'Email', type: 'email', required: true }],
    }, []);

    expect(readiness).toMatchObject({ ready: false });
    expect(readiness.blockers[0]).toContain('email');
  });
});

test('blocks password-labelled text controls even when the HTML type is text', () => {
  const resolution = resolveSuppliedFormField({
    snapshotId: 's-password-label',
    url: 'https://example.test/form',
    title: 'Form',
    elements: [{ id: 'e1', tag: 'input', type: 'text', label: 'Password' }],
  }, { field: 'Password', value: 'secret123' }, 0);

  expect(resolution).toMatchObject({
    status: 'blocked',
    targetId: 'e1',
  });
});

test('blocks commit when a filled control is invalid according to the page', async () => {
  const { analyzeFormSubmissionReadiness } = await import('../../src/slm/form-workflow');
  const readiness = analyzeFormSubmissionReadiness({
    snapshotId: 's-invalid',
    url: 'https://example.test/form',
    title: 'Form',
    elements: [{ id: 'e1', tag: 'input', label: 'Email', type: 'email', hasValue: true, valid: false }],
  }, [{ field: 'Email', value: 'not-an-email' }]);

  expect(readiness.ready).toBe(false);
  expect(readiness.blockers[0]).toContain('invalid');
});


describe('required radio-group readiness', () => {
  test('treats a required ARIA radio group as complete when any option is selected', async () => {
    const { analyzeFormSubmissionReadiness } = await import('../../src/slm/form-workflow');
    const readiness = analyzeFormSubmissionReadiness({
      snapshotId: 's-radio-complete',
      url: 'https://example.test/form',
      title: 'Form',
      elements: [
        { id: 'e1', tag: 'div', role: 'radio', type: 'radio', groupLabel: 'Plan', ariaLabel: 'Basic', required: true, checked: false },
        { id: 'e2', tag: 'div', role: 'radio', type: 'radio', groupLabel: 'Plan', ariaLabel: 'Pro', required: true, checked: true },
      ],
    }, [{ field: 'Plan', value: 'Pro' }]);

    expect(readiness).toEqual({ ready: true, blockers: [] });
  });

  test('reports one blocker for an unselected required radio group', async () => {
    const { analyzeFormSubmissionReadiness } = await import('../../src/slm/form-workflow');
    const readiness = analyzeFormSubmissionReadiness({
      snapshotId: 's-radio-empty',
      url: 'https://example.test/form',
      title: 'Form',
      elements: [
        { id: 'e1', tag: 'div', role: 'radio', type: 'radio', groupLabel: 'Plan', ariaLabel: 'Basic', required: true, checked: false },
        { id: 'e2', tag: 'div', role: 'radio', type: 'radio', groupLabel: 'Plan', ariaLabel: 'Pro', required: true, checked: false },
      ],
    }, []);

    expect(readiness.ready).toBe(false);
    expect(readiness.blockers).toEqual(['Required field "Plan" has no safe value in the task prompt.']);
  });
});
