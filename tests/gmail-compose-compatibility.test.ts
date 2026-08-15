import { resolve } from 'node:path';

import { afterAll, beforeAll, expect, test } from 'vitest';

import { BrowserManager, INTERACTIVE_DOM_ID_ATTRIBUTE } from '../src/browser';
import { extractDOMSnapshot } from '../src/content/dom-parser';
import { clickComposeSendInPage, runEmailComposeInPage, runTargetActionInPage } from '../src/content/page-action';
import { buildAuthorizationTargets } from '../src/slm/execution';
import { parseSuppliedFormFields } from '../src/slm/form-input';
import { resolveExplicitSubmitAction, resolveSuppliedFormField } from '../src/slm/form-workflow';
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

test('extracts Gmail compose fields, resolves supplied values, and identifies Send', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/gmail-compose-like.html`);
  const snapshot = await page.evaluate(extractDOMSnapshot, {
    attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE,
  });

  const recipient = snapshot.elements.find((element) => element.name === 'to');
  const subject = snapshot.elements.find((element) => element.name === 'subjectbox');
  const body = snapshot.elements.find((element) => element.type === 'contenteditable');
  const send = snapshot.elements.find((element) => element.role === 'button');

  expect(recipient).toMatchObject({ tag: 'input', role: 'combobox', ariaLabel: 'To recipients', type: 'text' });
  expect(subject).toMatchObject({ tag: 'input', ariaLabel: 'Subject', type: 'text' });
  expect(body).toMatchObject({ tag: 'div', role: 'textbox', ariaLabel: 'Message Body', type: 'contenteditable' });
  expect(send).toMatchObject({ tag: 'div', role: 'button', text: 'Send' });

  expect(resolveSuppliedFormField(snapshot, { field: 'to', value: 'recipient@example.com' }, 0)).toMatchObject({
    action: { type: 'TYPE', targetId: recipient?.id, value: 'recipient@example.com' },
  });
  expect(resolveSuppliedFormField(snapshot, { field: 'subject', value: 'Test subject' }, 1)).toMatchObject({
    action: { type: 'TYPE', targetId: subject?.id, value: 'Test subject' },
  });
  expect(resolveSuppliedFormField(snapshot, { field: 'message', value: 'Hello from AegisWeb' }, 2)).toMatchObject({
    action: { type: 'TYPE', targetId: body?.id, value: 'Hello from AegisWeb' },
  });
  expect(resolveExplicitSubmitAction(snapshot)).toEqual({ type: 'CLICK', targetId: send?.id });

  const targets = buildAuthorizationTargets(snapshot);
  expect(targets.find((target) => target.id === body?.id)?.kind).toBe('textarea');
  expect(targets.find((target) => target.id === send?.id)?.kind).toBe('button');
});




test('finds and confirms Gmail Send even when the semantic snapshot omits the control', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/gmail-compose-like.html`);
  await page.evaluate(() => {
    document.querySelector('[role="button"]')?.addEventListener('click', () => {
      document.querySelector('[role="dialog"]')?.remove();
    });
  });
  const source = clickComposeSendInPage.toString();
  const result = await page.evaluate((serialized) => {
    const action = (0, eval)(`(${serialized})`) as typeof clickComposeSendInPage;
    return action();
  }, source);
  expect(result).toEqual({ ok: true });
  expect(await page.locator('[role="dialog"]').count()).toBe(0);
});

test('parses the exact side-panel email syntax including @send', () => {
  expect(parseSuppliedFormFields([
    'recipients = binayashrestha862@gmail.com',
    'subject = ma binaya hancy ho',
    'message = hamro testing hudai xa',
    '@send = true',
  ].join('\n'))).toEqual({
    fields: [
      { field: 'recipients', value: 'binayashrestha862@gmail.com' },
      { field: 'subject', value: 'ma binaya hancy ho' },
      { field: 'message', value: 'hamro testing hudai xa' },
    ],
    errors: [],
    submit: true,
  });
});



test('atomically fills and sends a Gmail compose dialog without snapshot-local target IDs', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/gmail-compose-like.html`);
  await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const recipientInput = dialog.querySelector<HTMLInputElement>('[name="to"]')!;
    recipientInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !recipientInput.value.trim()) return;
      const email = recipientInput.value.trim();
      const chip = document.createElement('span');
      chip.setAttribute('email', email);
      chip.textContent = email;
      recipientInput.before(chip);
      recipientInput.value = '';
    });
    dialog.querySelector<HTMLElement>('[role="button"]')!.addEventListener('click', () => dialog.remove());
  });

  const source = runEmailComposeInPage.toString();
  const result = await page.evaluate(
    ({ serialized, input }) => {
      const compose = (0, eval)(`(${serialized})`) as typeof runEmailComposeInPage;
      return compose(input);
    },
    {
      serialized: source,
      input: {
        recipients: 'recipient@example.com',
        subject: 'Atomic subject',
        message: 'Atomic message body',
        send: true,
      },
    },
  );

  expect(result).toEqual({ ok: true });
  expect(await page.locator('[role="dialog"]').count()).toBe(0);
});

test('atomically fills a Gmail draft without clicking Send', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/gmail-compose-like.html`);
  await page.evaluate(() => {
    const recipientInput = document.querySelector<HTMLInputElement>('[name="to"]')!;
    recipientInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !recipientInput.value.trim()) return;
      const email = recipientInput.value.trim();
      const chip = document.createElement('span');
      chip.setAttribute('email', email);
      chip.textContent = email;
      recipientInput.before(chip);
      recipientInput.value = '';
    });
  });

  const source = runEmailComposeInPage.toString();
  const result = await page.evaluate(
    ({ serialized, input }) => {
      const compose = (0, eval)(`(${serialized})`) as typeof runEmailComposeInPage;
      return compose(input);
    },
    {
      serialized: source,
      input: {
        recipients: 'draft@example.com',
        subject: 'Draft subject',
        message: 'Draft body',
        send: false,
      },
    },
  );

  expect(result).toEqual({ ok: true });
  expect(await page.locator('[email="draft@example.com"]').textContent()).toBe('draft@example.com');
  expect(await page.locator('[name="subjectbox"]').inputValue()).toBe('Draft subject');
  expect(await page.locator('[contenteditable="true"]').textContent()).toBe('Draft body');
  expect(await page.locator('[role="dialog"]').count()).toBe(1);
});

test('types recipient, subject, and contenteditable message and clicks Send in page context', async () => {
  const page = await browserManager.getPage();
  await page.goto(`${server.url}/test-pages/gmail-compose-like.html`);
  const snapshot = await page.evaluate(extractDOMSnapshot, { attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE });
  const recipient = snapshot.elements.find((element) => element.name === 'to')!;
  const subject = snapshot.elements.find((element) => element.name === 'subjectbox')!;
  const body = snapshot.elements.find((element) => element.type === 'contenteditable')!;
  const send = snapshot.elements.find((element) => element.role === 'button')!;

  await page.evaluate(() => {
    (window as typeof window & { __sent?: boolean }).__sent = false;
    document.querySelector('[role="button"]')?.addEventListener('click', () => {
      (window as typeof window & { __sent?: boolean }).__sent = true;
      document.querySelector('[role="dialog"]')?.remove();
    });
  });

  const serializedPageAction = runTargetActionInPage.toString();
  const run = (targetValue: string, mode: 'CLICK' | 'TYPE' | 'SELECT', payload: string | null) => page.evaluate(
    ({ source, args }) => {
      const pageAction = (0, eval)(`(${source})`) as typeof runTargetActionInPage;
      return pageAction(...args);
    },
    {
      source: serializedPageAction,
      args: [INTERACTIVE_DOM_ID_ATTRIBUTE, targetValue, mode, payload] as const,
    },
  );

  expect(await run(recipient.id, 'TYPE', 'recipient@example.com')).toMatchObject({ ok: true });
  expect(await run(subject.id, 'TYPE', 'Subject text')).toMatchObject({ ok: true });
  expect(await run(body.id, 'TYPE', 'Message body text')).toMatchObject({ ok: true });

  expect(await page.locator('[name="to"]').inputValue()).toBe('recipient@example.com');
  expect(await page.locator('[name="subjectbox"]').inputValue()).toBe('Subject text');
  expect(await page.locator('[contenteditable="true"]').textContent()).toBe('Message body text');

  expect(await run(send.id, 'CLICK', null)).toEqual({ ok: true });
  expect(await page.evaluate(() => (window as typeof window & { __sent?: boolean }).__sent)).toBe(true);
  expect(await page.locator('[role="dialog"]').count()).toBe(0);
});
