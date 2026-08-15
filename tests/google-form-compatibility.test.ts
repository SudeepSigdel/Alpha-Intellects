import { resolve } from 'node:path';

import { afterAll, beforeAll, expect, test } from 'vitest';

import { BrowserManager, INTERACTIVE_DOM_ID_ATTRIBUTE } from '../src/browser';
import { extractDOMSnapshot } from '../src/content/dom-parser';
import { runFormSubmitInPage, runTargetActionInPage } from '../src/content/page-action';
import { resolveExplicitSubmitAction, resolveSuppliedFormField } from '../src/slm/form-workflow';
import { derivePromptTaskContext } from '../src/slm/prompt-task-context';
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

test('extracts and resolves Google Forms-style ARIA radio and submit controls', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/google-form-like.html`);
  const snapshot = await page.evaluate(extractDOMSnapshot, {
    attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE,
  });

  const radio = snapshot.elements.find((element) => element.role === 'radio');
  const submit = snapshot.elements.find((element) => element.role === 'button');
  expect(radio).toMatchObject({
    tag: 'div',
    role: 'radio',
    type: 'radio',
    ariaLabel: 'Option 1',
    groupLabel: 'select option',
    checked: false,
    required: true,
  });
  expect(submit).toMatchObject({ tag: 'div', role: 'button', text: 'Submit' });

  expect(resolveSuppliedFormField(snapshot, { field: 'select option', value: 'Option 1' }, 0)).toMatchObject({
    action: { type: 'CLICK', targetId: radio?.id },
  });
  expect(resolveExplicitSubmitAction(snapshot)).toEqual({ type: 'CLICK', targetId: submit?.id });
});


test('derives prompt-only example data for safe Google Forms controls and skips password', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/google-form-like.html`);
  const snapshot = await page.evaluate(extractDOMSnapshot, {
    attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE,
  });
  const intent = derivePromptTaskContext(
    'Fill this form using example data, select Option 1, and do not submit it.',
    snapshot,
  );

  expect(intent.kind).toBe('FORM');
  expect(intent.submit).toBe(false);
  expect(intent.fields).toEqual(expect.arrayContaining([
    { field: 'name', value: 'Test User' },
    { field: 'select option', value: 'Option 1' },
  ]));
  expect(intent.fields.some((field) => /password/i.test(field.field))).toBe(false);
});


test('confirms a form submit only when the page accepts the commit', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/google-form-like.html`);
  const snapshot = await page.evaluate(extractDOMSnapshot, {
    attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE,
  });
  const submit = snapshot.elements.find((element) => element.role === 'button')!;
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[role="button"]')?.addEventListener('click', () => {
      document.querySelector('main')?.remove();
      document.body.textContent = 'Response recorded';
    });
  });

  const source = runFormSubmitInPage.toString();
  const result = await page.evaluate(({ serialized, target }) => {
    const submitForm = (0, eval)(`(${serialized})`) as typeof runFormSubmitInPage;
    return submitForm('data-browser-interactive-id', target);
  }, { serialized: source, target: submit.id });

  expect(result).toEqual({ ok: true });
  expect(await page.locator('body').textContent()).toContain('Response recorded');
});


test('executes a prompt-only safe form workflow end to end with fresh snapshots', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/google-form-like.html`);
  const initial = await page.evaluate(extractDOMSnapshot, {
    attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE,
  });
  const intent = derivePromptTaskContext(
    'Fill this form using example data, select Option 1, and do not submit it.',
    initial,
  );
  const source = runTargetActionInPage.toString();
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[role="radio"]')?.addEventListener('click', (event) => {
      (event.currentTarget as HTMLElement).setAttribute('aria-checked', 'true');
    });
  });

  for (const [index, field] of intent.fields.entries()) {
    const fresh = await page.evaluate(extractDOMSnapshot, {
      attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE,
    });
    const resolution = resolveSuppliedFormField(fresh, field, index);
    expect(resolution.status).toBe('action');
    const action = resolution.action!;
    const result = await page.evaluate(({ serialized, target, mode, payload }) => {
      const run = (0, eval)(`(${serialized})`) as typeof runTargetActionInPage;
      return run('data-browser-interactive-id', target, mode, payload);
    }, {
      serialized: source,
      target: 'targetId' in action ? action.targetId : '',
      mode: action.type as 'CLICK' | 'TYPE' | 'SELECT',
      payload: 'value' in action ? action.value : null,
    });
    expect(result.ok).toBe(true);
  }

  expect(await page.locator('[aria-labelledby="name-question"]').inputValue()).toBe('Test User');
  expect(await page.locator('[aria-labelledby="password-question"]').inputValue()).toBe('');
  expect(await page.locator('[role="radio"]').getAttribute('aria-checked')).toBe('true');
});
