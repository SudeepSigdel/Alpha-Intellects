import { expect, test } from 'vitest';

import { buildModelRequest, domSnapshotToContext } from '../../src/model/DOMContextAdapter';
import { validateModelRequest } from '../../src/model/Model';
import type { DOMSnapshot } from '../../src/contracts/dom-schema';

const baseSnapshot: DOMSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/register',
  title: 'Register',
  elements: [
    {
      id: 'e1',
      tag: 'input',
      role: 'textbox',
      label: 'Email',
      placeholder: 'you@example.com',
      type: 'email',
      name: 'email',
    },
    {
      id: 'e2',
      tag: 'input',
      role: 'textbox',
      label: 'Password',
      type: 'password',
      name: 'password',
    },
    {
      id: 'e3',
      tag: 'textarea',
      role: 'textbox',
      label: 'Notes',
      placeholder: 'Add notes',
      name: 'notes',
    },
    {
      id: 'e4',
      tag: 'select',
      role: 'combobox',
      label: 'Country',
      name: 'country',
      selected: true,
      options: [
        { value: '', text: 'Select a country' },
        { value: 'np', text: 'Nepal', selected: true },
        { value: 'in', text: 'India' },
      ],
    },
    {
      id: 'e5',
      tag: 'input',
      role: 'checkbox',
      label: 'Remember me',
      type: 'checkbox',
      name: 'remember',
      checked: true,
    },
    {
      id: 'e6',
      tag: 'button',
      role: 'button',
      text: 'Sign in',
      disabled: true,
    },
    {
      id: 'e7',
      tag: 'button',
      role: 'button',
      ariaLabel: 'Search',
    },
    {
      id: 'e8',
      tag: 'a',
      role: 'link',
      text: 'Create account',
    },
  ],
};

test('serializes a semantic DOM snapshot into a compact deterministic context', () => {
  const context = domSnapshotToContext(baseSnapshot);

  expect(context).toBe([
    'PAGE',
    'title: Register',
    'url: https://example.com/register',
    '',
    'ELEMENTS',
    '[e1] input role=textbox label=Email placeholder=you@example.com type=email name=email',
    '[e2] input role=textbox label=Password type=password name=password',
    '[e3] textarea role=textbox label=Notes placeholder="Add notes" name=notes',
    '[e4] select role=combobox label=Country name=country selected',
    '  - option value="" text="Select a country"',
    '  - option value=np text=Nepal selected',
    '  - option value=in text=India',
    '[e5] input role=checkbox label="Remember me" type=checkbox name=remember checked',
    '[e6] button role=button text="Sign in" disabled',
    '[e7] button role=button ariaLabel=Search',
    '[e8] a role=link text="Create account"',
  ].join('\n'));
});

test('builds a valid model request from a snapshot', () => {
  const request = buildModelRequest('Fill out the registration form', baseSnapshot);

  expect(request).toEqual({
    task: 'Fill out the registration form',
    context: domSnapshotToContext(baseSnapshot),
    snapshot: baseSnapshot,
  });
  expect(() => validateModelRequest(request)).not.toThrow();
});

test('omits optional fields that are not present', () => {
  const snapshot: DOMSnapshot = {
    snapshotId: 's2',
    url: 'https://example.com/empty',
    title: '',
    elements: [
      {
        id: 'e1',
        tag: 'button',
      },
    ],
  };

  expect(domSnapshotToContext(snapshot)).toBe([
    'PAGE',
    'title: ""',
    'url: https://example.com/empty',
    '',
    'ELEMENTS',
    '[e1] button',
  ].join('\n'));
});

test('does not introduce sensitive values that are absent from the snapshot contract', () => {
  const snapshot = {
    snapshotId: 's3',
    url: 'https://example.com/login',
    title: 'Login',
    elements: [
      {
        id: 'e1',
        tag: 'input',
        type: 'password',
        label: 'Password',
        placeholder: 'Enter your password',
        value: 'super-secret-password',
      },
    ],
  } as unknown as DOMSnapshot;

  const context = domSnapshotToContext(snapshot);

  expect(context).toContain('type=password');
  expect(context).toContain('label=Password');
  expect(context).toContain('placeholder="Enter your password"');
  expect(context).not.toContain('super-secret-password');
  expect(context).not.toContain('value=');
});

test('is deterministic for the same snapshot input', () => {
  const first = domSnapshotToContext(baseSnapshot);
  const second = domSnapshotToContext(baseSnapshot);

  expect(second).toBe(first);
});

test('handles an empty element list', () => {
  const snapshot: DOMSnapshot = {
    snapshotId: 's4',
    url: 'https://example.com/empty',
    title: 'Empty',
    elements: [],
  };

  expect(domSnapshotToContext(snapshot)).toBe([
    'PAGE',
    'title: Empty',
    'url: https://example.com/empty',
    '',
    'ELEMENTS',
    '(none)',
  ].join('\n'));
});

test('remains deterministic for larger snapshots', () => {
  const snapshot: DOMSnapshot = {
    snapshotId: 's5',
    url: 'https://example.com/large',
    title: 'Large',
    elements: Array.from({ length: 120 }, (_, index) => ({
      id: `e${index + 1}`,
      tag: index % 2 === 0 ? 'input' : 'button',
      role: index % 2 === 0 ? 'textbox' : 'button',
      label: `Field ${index + 1}`,
      type: index % 2 === 0 ? 'text' : undefined,
      text: index % 2 === 0 ? undefined : `Action ${index + 1}`,
      name: `name-${index + 1}`,
      disabled: index % 10 === 0 ? true : undefined,
    })),
  };

  const first = domSnapshotToContext(snapshot);
  const second = domSnapshotToContext(snapshot);

  expect(second).toBe(first);
  expect(first).toContain('[e1] input role=textbox label="Field 1" type=text name=name-1 disabled');
  expect(first).toContain('[e120] button role=button text="Action 120" label="Field 120" name=name-120');
});
