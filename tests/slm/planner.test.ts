import { expect, test, vi } from 'vitest';

import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import { buildInferencePrompt } from '../../src/model/action-prompt';
import { domSnapshotToContext } from '../../src/model/DOMContextAdapter';
import { planActions } from '../../src/slm/planner';

const snapshot: DOMSnapshot = {
  snapshotId: 's42',
  url: 'http://127.0.0.1:5500/test-site/index.html',
  title: 'Browser Controller Test Site',
  elements: [
    {
      id: 'e1',
      tag: 'input',
      role: 'textbox',
      label: 'Name',
      type: 'text',
      name: 'name',
    },
    {
      id: 'e2',
      tag: 'select',
      role: 'combobox',
      label: 'Country',
      options: [
        { value: '', text: 'Select a country', selected: true },
        { value: 'Nepal', text: 'Nepal' },
      ],
    },
    {
      id: 'e3',
      tag: 'button',
      role: 'button',
      text: 'Submit',
    },
  ],
};

function controllerReturning(value: DOMSnapshot) {
  return {
    extractDOMSnapshot: vi.fn().mockResolvedValue(value),
  };
}

test('connects the UI goal and DOM snapshot to the typed action prompt', async () => {
  const controller = controllerReturning(snapshot);

  const result = await planActions('  Fill the form and submit it  ', {
    controller,
    requestId: 'req-planner-1',
  });

  expect(controller.extractDOMSnapshot).toHaveBeenCalledOnce();
  expect(result.status).toBe('ready');
  expect(result.domError).toBeNull();
  expect(result.request).toMatchObject({
    requestId: 'req-planner-1',
    goal: 'Fill the form and submit it',
    snapshot,
    taskContext: {
      task_type: 'browser_action_proposal',
      allowed_capabilities: ['CLICK', 'TYPE', 'SELECT', 'SCROLL', 'NAVIGATE'],
      denied_capabilities: ['UPLOAD', 'PAYMENT', 'SEND_EMAIL', 'FILE_READ'],
    },
  });
  expect(result.domContext).toBe(domSnapshotToContext(snapshot));
  expect(result.request?.prompt).toBe(result.prompt);
  expect(result.prompt).toBe(buildInferencePrompt(result.request!));
  expect(result.prompt).toContain('User goal: Fill the form and submit it');
  expect(result.prompt).toContain('[e1] input role=textbox label=Name type=text name=name');
  expect(result.prompt).toContain('[e3] button role=button text=Submit');
});

test('passes an explicit task-context contract into the final prompt', async () => {
  const result = await planActions('Click submit', {
    controller: controllerReturning(snapshot),
    requestId: 'req-planner-2',
    taskContext: {
      task_type: 'form_submission',
      allowed_capabilities: ['CLICK'],
      denied_capabilities: ['TYPE', 'NAVIGATE'],
    },
  });

  expect(result.request?.taskContext).toEqual({
    task_type: 'form_submission',
    allowed_capabilities: ['CLICK'],
    denied_capabilities: ['TYPE', 'NAVIGATE'],
    completed_actions: [],
    blocked_actions: [],
  });
  expect(result.prompt).toContain('"task_type": "form_submission"');
  expect(result.prompt).toContain('"CLICK"');
});

test('fails closed without building a prompt when DOM extraction fails', async () => {
  const controller = {
    extractDOMSnapshot: vi.fn().mockRejectedValue(
      new Error('Could not extract DOM snapshot: no content script'),
    ),
  };

  const result = await planActions('Fill out the form', {
    controller,
    requestId: 'req-planner-3',
  });

  expect(result.status).toBe('blocked');
  expect(result.domError).toContain('no content script');
  expect(result.request).toBeNull();
  expect(result.domContext).toBeNull();
  expect(result.prompt).toBeNull();
});

test('returns no request or prompt for an empty UI goal without extracting the DOM', async () => {
  const controller = controllerReturning(snapshot);

  const result = await planActions('   ', {
    controller,
    requestId: 'req-planner-4',
  });

  expect(controller.extractDOMSnapshot).not.toHaveBeenCalled();
  expect(result).toEqual({
    status: 'empty',
    request: null,
    prompt: null,
    domContext: null,
    domError: null,
  });
});
