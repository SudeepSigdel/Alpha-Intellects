import { resolve } from 'node:path';

import { afterAll, beforeAll, expect, test, vi } from 'vitest';

import { BrowserManager, INTERACTIVE_DOM_ID_ATTRIBUTE } from '../src/browser';
import type { BrowserTaskPlan } from '../src/contracts/browser-task-plan-schema';
import { extractDOMSnapshot } from '../src/content/dom-parser';
import { runFormSubmitInPage, runTargetActionInPage } from '../src/content/page-action';
import { analyzeBrowserTask, deterministicRecoveryIsExecutable, generateTaskFieldContent, type GeneratedContentEvent } from '../src/slm/browser-task-planner';
import { analyzeFormSubmissionReadiness, isSuppliedFormFieldRetained, resolveExplicitSubmitAction, resolveSuppliedFormField } from '../src/slm/form-workflow';
import { startStaticServer, type StaticServerHandle } from './helpers/static-server';

const repoRoot = resolve(process.cwd());
let server: StaticServerHandle;
let browserManager: BrowserManager;

beforeAll(async () => {
  server = await startStaticServer(repoRoot);
  browserManager = new BrowserManager({ headless: true, reusePage: true });
  await browserManager.launch();
});

afterAll(async () => {
  await browserManager.close();
  await server.close();
});

test('fills generated Message content before blocking submission on missing required sender fields', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/contact-form-like.html`);
  const snapshot = await page.evaluate(extractDOMSnapshot, { attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE });
  const wrongPlan: BrowserTaskPlan = { pageMode: 'MAIL_COMPOSER', steps: [], commit: 'SEND', unresolved: [], reason: 'Email task.' };
  const repairedPlan: BrowserTaskPlan = {
    pageMode: 'CONTACT_FORM',
    steps: [{ operation: 'GENERATE_AND_TYPE', targetField: 'Message', instruction: 'Write a professional invitation.' }],
    commit: 'SUBMIT', unresolved: [], reason: 'Contact form task.',
  };
  const inferTaskPlan = vi.fn().mockResolvedValueOnce(wrongPlan).mockResolvedValueOnce(repairedPlan);
  const generateFieldContent = vi.fn(async () => ({
    text: 'You are warmly invited to the Open Source Club Nepal cybersecurity ceremony. We would be honored by your presence.',
  }));
  const model = { inferTaskPlan, generateFieldContent };
  const goal = 'Write an invitation in the Message field for an Open Source Club Nepal cybersecurity ceremony and send it to recipient@example.com now.';
  const analysis = await analyzeBrowserTask(goal, snapshot, model);
  const step = analysis.plan.steps[0];
  if (!step || step.operation !== 'GENERATE_AND_TYPE') throw new Error('Expected generated Message step.');
  const message = await generateTaskFieldContent(goal, snapshot, step, model);
  const resolution = resolveSuppliedFormField(snapshot, { field: 'Message', value: message }, 0);
  expect(resolution.action).toMatchObject({ type: 'TYPE' });

  const action = resolution.action!;
  const result = await page.evaluate(({ source, target, value }) => {
    const run = (0, eval)(`(${source})`) as typeof runTargetActionInPage;
    return run('data-browser-interactive-id', target, 'TYPE', value);
  }, { source: runTargetActionInPage.toString(), target: 'targetId' in action ? action.targetId : '', value: message });
  expect(result).toMatchObject({ ok: true });
  expect(await page.locator('#message').inputValue()).toContain('warmly invited');
  expect(await page.locator('#email').inputValue()).toBe('');

  const after = await page.evaluate(extractDOMSnapshot, { attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE });
  expect(isSuppliedFormFieldRetained(after, { field: 'Message', value: message })).toBe(true);
  expect(after.elements.find((element) => element.htmlId === 'message')).toMatchObject({ valueLength: message.length });
  const readiness = analyzeFormSubmissionReadiness(after, [{ field: 'Message', value: message }]);
  expect(readiness.ready).toBe(false);
  expect(readiness.blockers.join(' ')).toContain('name');
  expect(readiness.blockers.join(' ')).toContain('email');
});

test('executes safe deterministic recovery while keeping generated text in the local model pass', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/contact-form-like.html`);
  const snapshot = await page.evaluate(extractDOMSnapshot, { attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE });
  const invalidPlan: BrowserTaskPlan = {
    pageMode: 'MAIL_COMPOSER', steps: [], commit: 'SEND', unresolved: [], reason: 'Sent email.',
  };
  const generatedMessage = 'Hello, I would like to invite you to lead a practical workshop for senior web developers. Your experience would provide valuable guidance to the participants, and we would be grateful for your contribution.';
  const model = {
    inferTaskPlan: vi.fn().mockResolvedValueOnce(invalidPlan).mockResolvedValueOnce(invalidPlan),
    generateFieldContent: vi.fn(async () => ({ text: generatedMessage })),
  };
  const goal = 'Write a complete professional workshop request message in the Message field. Do not submit the form.';

  const analysis = await analyzeBrowserTask(goal, snapshot, model);
  expect(analysis.source).toBe('deterministic-fallback');
  expect(deterministicRecoveryIsExecutable(analysis)).toBe(true);
  expect(analysis.plan).toMatchObject({
    pageMode: 'CONTACT_FORM', commit: 'NONE',
    steps: [{ operation: 'GENERATE_AND_TYPE', targetField: 'Message' }],
  });

  const step = analysis.plan.steps[0];
  if (!step || step.operation !== 'GENERATE_AND_TYPE') throw new Error('Expected recovered Message generation step.');
  const contentEvents: GeneratedContentEvent[] = [];
  const message = await generateTaskFieldContent(goal, snapshot, step, model, {
    onEvent: (event) => contentEvents.push(event),
  });
  expect(contentEvents.map((event) => event.stage)).toEqual([
    'GENERATION_REQUESTED', 'GENERATION_RECEIVED', 'CONTENT_VALIDATED',
  ]);
  expect(JSON.stringify(contentEvents)).not.toContain(generatedMessage);

  const resolution = resolveSuppliedFormField(snapshot, { field: 'Message', value: message }, 0);
  const action = resolution.action!;
  const result = await page.evaluate(({ source, target, value }) => {
    const run = (0, eval)(`(${source})`) as typeof runTargetActionInPage;
    return run('data-browser-interactive-id', target, 'TYPE', value);
  }, { source: runTargetActionInPage.toString(), target: 'targetId' in action ? action.targetId : '', value: message });

  expect(result.ok).toBe(true);
  expect(await page.locator('#message').inputValue()).toBe(generatedMessage);
  expect(await page.locator('#contact-form').isVisible()).toBe(true);
  expect(await page.locator('#success').isHidden()).toBe(true);
  const after = await page.evaluate(extractDOMSnapshot, { attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE });
  expect(isSuppliedFormFieldRetained(after, { field: 'Message', value: generatedMessage })).toBe(true);
});

test('submits a completed contact form and confirms page acceptance', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/contact-form-like.html`);
  const fields = [
    { field: 'Name', value: 'Test Sender' },
    { field: 'Email', value: 'sender@example.com' },
    { field: 'Message', value: 'Professional invitation message.' },
  ];
  for (const field of fields) {
    const snapshot = await page.evaluate(extractDOMSnapshot, { attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE });
    const resolution = resolveSuppliedFormField(snapshot, field, 0);
    const action = resolution.action!;
    const result = await page.evaluate(({ source, target, value }) => {
      const run = (0, eval)(`(${source})`) as typeof runTargetActionInPage;
      return run('data-browser-interactive-id', target, 'TYPE', value);
    }, { source: runTargetActionInPage.toString(), target: 'targetId' in action ? action.targetId : '', value: field.value });
    expect(result.ok).toBe(true);
  }

  const readySnapshot = await page.evaluate(extractDOMSnapshot, { attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE });
  expect(analyzeFormSubmissionReadiness(readySnapshot, fields).ready).toBe(true);
  const submit = resolveExplicitSubmitAction(readySnapshot)!;
  const result = await page.evaluate(({ source, target }) => {
    const run = (0, eval)(`(${source})`) as typeof runFormSubmitInPage;
    return run('data-browser-interactive-id', target);
  }, { source: runFormSubmitInPage.toString(), target: 'targetId' in submit ? submit.targetId : '' });

  expect(result).toEqual({ ok: true });
  expect(await page.locator('body').textContent()).toContain('Message sent successfully');
});
