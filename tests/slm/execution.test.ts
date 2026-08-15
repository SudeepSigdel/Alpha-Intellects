import { expect, test, vi } from 'vitest';

import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import type { ReadyPlanningResult } from '../../src/slm/planner';
import { buildAuthorizationTargets, executeProposalSafely } from '../../src/slm/execution';
import type { ExtensionController } from '../../src/sidepanel/ExtensionController';

const snapshot: DOMSnapshot = {
  snapshotId: 's1',
  url: 'https://example.test/form',
  title: 'Form',
  elements: [
    { id: 'e1', tag: 'input', role: 'textbox', type: 'text', label: 'Name' },
    { id: 'e2', tag: 'input', role: 'textbox', type: 'password', label: 'Password' },
    { id: 'e3', tag: 'select', role: 'combobox', label: 'Country' },
    { id: 'e4', tag: 'button', role: 'button', text: 'Submit' },
  ],
};

const plan: ReadyPlanningResult = {
  status: 'ready',
  request: {
    requestId: 'r1',
    goal: 'Fill out this form',
    snapshot,
    taskContext: {
      allowed_capabilities: ['CLICK', 'TYPE', 'SELECT', 'SCROLL'],
      denied_capabilities: ['NAVIGATE'],
    },
  },
  prompt: 'prompt',
  domContext: 'context',
  domError: null,
};

function controllerMock() {
  return {
    extractDOMSnapshot: vi.fn().mockResolvedValue(snapshot),
    type: vi.fn().mockResolvedValue({ success: true, action: 'TYPE', target: 'e1', value: 'Ada' }),
    click: vi.fn().mockResolvedValue({ success: true, action: 'CLICK', target: 'e4' }),
    select: vi.fn().mockResolvedValue({ success: true, action: 'SELECT', target: 'e3', value: 'Nepal' }),
    scroll: vi.fn().mockResolvedValue({ success: true, action: 'SCROLL', value: '500' }),
    navigate: vi.fn().mockResolvedValue({ success: true, action: 'NAVIGATE', value: 'https://example.test' }),
  } as unknown as ExtensionController;
}

test('maps semantic DOM elements into security target kinds', () => {
  expect(buildAuthorizationTargets(snapshot)).toEqual([
    { id: 'e1', kind: 'text-input', disabled: false },
    { id: 'e2', kind: 'password-input', disabled: false },
    { id: 'e3', kind: 'select', disabled: false },
    { id: 'e4', kind: 'button', disabled: false },
  ]);
});

test('executes an allowed TYPE proposal using its semantic element id', async () => {
  const controller = controllerMock();
  const result = await executeProposalSafely({
    version: 1,
    requestId: 'r1',
    snapshotId: 's1',
    type: 'TYPE',
    targetId: 'e1',
    value: 'Ada Lovelace',
  }, plan, controller);

  expect(result.allowed).toBe(true);
  expect(controller.type).toHaveBeenCalledWith('e1', 'Ada Lovelace');
});

test('reports validation, authorization, and browser execution stages without action values', async () => {
  const controller = controllerMock();
  const onEvent = vi.fn();
  await executeProposalSafely({
    version: 1, requestId: 'r1', snapshotId: 's1', type: 'TYPE', targetId: 'e1', value: 'private typed value',
  }, plan, controller, { onEvent });

  expect(onEvent.mock.calls.map(([event]) => event.stage)).toEqual([
    'ACTION_VALIDATED', 'AUTHORIZATION_ALLOWED', 'EXECUTION_STARTED', 'EXECUTION_SUCCEEDED',
  ]);
  expect(JSON.stringify(onEvent.mock.calls)).not.toContain('private typed value');
});

test('blocks password typing before calling the browser controller', async () => {
  const controller = controllerMock();
  const result = await executeProposalSafely({
    version: 1,
    requestId: 'r1',
    snapshotId: 's1',
    type: 'TYPE',
    targetId: 'e2',
    value: 'secret',
  }, plan, controller);

  expect(result).toEqual({ allowed: false, reasonCode: 'SENSITIVE_TARGET' });
  expect(controller.type).not.toHaveBeenCalled();
});

test('rejects a stale proposal when the live DOM snapshot no longer matches the planned snapshot', async () => {
  const stalePlan: ReadyPlanningResult = {
    ...plan,
    request: {
      ...plan.request,
      goal: 'Submit the form.',
    },
  };
  const controller = {
    ...controllerMock(),
    extractDOMSnapshot: vi.fn().mockResolvedValue({
      ...snapshot,
      title: 'Updated Form',
      elements: [
        ...snapshot.elements,
        { id: 'e5', tag: 'button', role: 'button', text: 'Changed' },
      ],
    }),
  } as unknown as ExtensionController;

  const result = await executeProposalSafely({
    version: 1,
    requestId: 'r1',
    snapshotId: 's1',
    type: 'CLICK',
    targetId: 'e4',
  }, stalePlan, controller);

  expect(result).toEqual({ allowed: false, reasonCode: 'STALE_SNAPSHOT' });
  expect(controller.click).not.toHaveBeenCalled();
});

test('does not submit a form unless the goal explicitly asks for submission', async () => {
  const controller = controllerMock();
  const result = await executeProposalSafely({
    version: 1,
    requestId: 'r1',
    snapshotId: 's1',
    type: 'CLICK',
    targetId: 'e4',
  }, plan, controller);

  expect(result).toEqual({ allowed: false, reasonCode: 'EXPLICIT_CONFIRMATION_REQUIRED' });
  expect(controller.click).not.toHaveBeenCalled();
});
