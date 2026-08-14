import { expect, test, vi } from 'vitest';

import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import type { Model, ModelRequest } from '../../src/model/types';
import { inferPlannedAction } from '../../src/slm/inference';
import type { ReadyPlanningResult } from '../../src/slm/planner';

const snapshot: DOMSnapshot = {
  snapshotId: 's-model-1',
  url: 'https://example.test/form',
  title: 'Example form',
  elements: [{ id: 'e1', tag: 'button', role: 'button', text: 'Submit' }],
};

const plan: ReadyPlanningResult = {
  status: 'ready',
  request: {
    requestId: 'req-model-1',
    goal: 'Click submit',
    snapshot,
    taskContext: {
      task_type: 'browser_action_proposal',
      allowed_capabilities: ['CLICK'],
    },
    prompt: 'FINAL ACTION PROMPT WITH [e1]',
  },
  prompt: 'FINAL ACTION PROMPT WITH [e1]',
  domContext: 'PAGE\nELEMENTS\n[e1] button text=Submit',
  domError: null,
};

function modelReturning(text: string): Model & {
  initialize: ReturnType<typeof vi.fn>;
  generate: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
} {
  return {
    initialize: vi.fn().mockResolvedValue(undefined),
    generate: vi.fn().mockResolvedValue({ text, latencyMs: 12 }),
    dispose: vi.fn().mockResolvedValue(undefined),
  };
}

test('passes the exact action prompt and contracts to the model', async () => {
  const model = modelReturning('{"type":"CLICK","targetId":"e1"}');

  const result = await inferPlannedAction(plan, { model });

  expect(model.initialize).toHaveBeenCalledOnce();
  expect(model.generate).toHaveBeenCalledWith({
    task: 'Click submit',
    context: plan.domContext,
    snapshot,
    prompt: plan.prompt,
    requestId: 'req-model-1',
    taskContext: plan.request.taskContext,
  } satisfies ModelRequest);
  expect(result.proposal).toEqual({
    version: 1,
    requestId: 'req-model-1',
    snapshotId: 's-model-1',
    type: 'CLICK',
    targetId: 'e1',
  });
  expect(result.latencyMs).toBe(12);
  expect(model.dispose).toHaveBeenCalledOnce();
});

test('rejects malformed model output and still disposes the model', async () => {
  const model = modelReturning('not valid JSON');

  await expect(inferPlannedAction(plan, { model })).rejects.toThrow();
  expect(model.dispose).toHaveBeenCalledOnce();
});

test('rejects unsupported model actions before they reach execution', async () => {
  const model = modelReturning('{"type":"UPLOAD","targetId":"e1"}');

  await expect(inferPlannedAction(plan, { model })).rejects.toThrow(/unsupported action/i);
  expect(model.dispose).toHaveBeenCalledOnce();
});
