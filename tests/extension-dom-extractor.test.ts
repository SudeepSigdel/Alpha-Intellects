import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { BrowserManager, INTERACTIVE_DOM_ID_ATTRIBUTE } from '../src/browser';
import { ExtensionController } from '../src/sidepanel/ExtensionController';
import { extractDOMSnapshot } from '../src/content/dom-parser';
import { buildModelRequest } from '../src/model/DOMContextAdapter';
import { MockModel } from '../src/model/MockModel';
import { startStaticServer, type StaticServerHandle } from './helpers/static-server';

const repoRoot = resolve(process.cwd());

let server: StaticServerHandle;
let pageUrl: string;
let browserManager: BrowserManager;
let extensionController: ExtensionController;

beforeAll(async () => {
  server = await startStaticServer(repoRoot);
  browserManager = new BrowserManager({
    headless: true,
    reusePage: true,
  });
  extensionController = new ExtensionController();
  await browserManager.launch();
  pageUrl = `${server.url}/test-pages/extension-dom.html`;
});

beforeEach(async () => {
  const page = await browserManager.getPage();
  await page.goto(pageUrl);
});

afterAll(async () => {
  await browserManager.close();
  await server.close();
});

test('extracts the canonical DOMSnapshot through EXTRACT_DOM and builds a model request', async () => {
  const page = await browserManager.getPage();
  const originalChrome = (globalThis as { chrome?: typeof chrome }).chrome;

  try {
    (globalThis as { chrome: typeof chrome }).chrome = {
      tabs: {
        query: async () => [{ id: 1 }],
      } as unknown as typeof chrome.tabs,
      runtime: {
        sendMessage: async (request: unknown) => {
          expect(request).toMatchObject({
            type: 'EXTRACT_DOM',
            tabId: 1,
          });

          const snapshot = await page.evaluate(extractDOMSnapshot, {
            attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE,
          });

          return {
            ok: true,
            snapshot,
          };
        },
      } as unknown as typeof chrome.runtime,
    } as typeof chrome;

    const snapshot = await extensionController.extractDOMSnapshot();
    const request = buildModelRequest('Fill out the form', snapshot);
    const model = new MockModel({ responsePrefix: 'Test model' });

    expect(snapshot.snapshotId).toBe('s1');
    expect(snapshot.url).toBe(pageUrl);
    expect(snapshot.title).toBe('Extension DOM Fixture');
    expect(() => structuredClone(snapshot)).not.toThrow();
    expect(JSON.stringify(snapshot)).not.toContain('prefilled@example.com');
    expect(JSON.stringify(snapshot)).not.toContain('super-secret-password');
    expect(JSON.stringify(snapshot)).not.toContain('Remember to keep this private.');

    expect(snapshot.elements.map((element) => element.id)).toEqual([
      'e1',
      'e2',
      'e3',
      'e4',
      'e5',
      'e6',
      'e7',
      'e8',
      'e9',
      'e10',
      'e11',
      'e12',
    ]);
    expect(snapshot.elements.map((element) => element.tag)).toEqual([
      'input',
      'input',
      'textarea',
      'select',
      'input',
      'input',
      'input',
      'button',
      'button',
      'button',
      'button',
      'a',
    ]);

    expect(snapshot.elements[0]).toMatchObject({
      id: 'e1',
      tag: 'input',
      role: 'textbox',
      label: 'Email address',
      placeholder: 'you@example.com',
      type: 'email',
      name: 'email',
    });
    expect(snapshot.elements[1]).toMatchObject({
      id: 'e2',
      tag: 'input',
      role: 'textbox',
      label: 'Password',
      placeholder: 'Enter your password',
      type: 'password',
      name: 'password',
    });
    expect(snapshot.elements[2]).toMatchObject({
      id: 'e3',
      tag: 'textarea',
      role: 'textbox',
      label: 'Notes',
      placeholder: 'Add a short note',
      name: 'notes',
    });
    expect(snapshot.elements[3]).toMatchObject({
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
        { value: 'us', text: 'USA' },
      ],
    });
    expect(snapshot.elements[4]).toMatchObject({
      id: 'e5',
      tag: 'input',
      role: 'checkbox',
      label: 'Remember me',
      type: 'checkbox',
      name: 'remember',
      checked: true,
    });
    expect(snapshot.elements[5]).toMatchObject({
      id: 'e6',
      tag: 'input',
      role: 'radio',
      label: 'Email',
      type: 'radio',
      name: 'contact',
      checked: false,
    });
    expect(snapshot.elements[6]).toMatchObject({
      id: 'e7',
      tag: 'input',
      role: 'radio',
      label: 'Phone',
      type: 'radio',
      name: 'contact',
      checked: true,
    });
    expect(snapshot.elements[7]).toMatchObject({
      id: 'e8',
      tag: 'button',
      role: 'button',
      text: 'Sign in',
    });
    expect(snapshot.elements[8]).toMatchObject({
      id: 'e9',
      tag: 'button',
      role: 'button',
      ariaLabel: 'Search',
    });
    expect(snapshot.elements[9]).toMatchObject({
      id: 'e10',
      tag: 'button',
      role: 'switch',
      label: 'Invite team',
    });
    expect(snapshot.elements[10]).toMatchObject({
      id: 'e11',
      tag: 'button',
      role: 'button',
      disabled: true,
      text: 'Disabled control',
    });
    expect(snapshot.elements[11]).toMatchObject({
      id: 'e12',
      tag: 'a',
      role: 'link',
      text: 'Create account',
    });

    expect(request.snapshot).toEqual(snapshot);
    expect(request.context).toContain('[e1] input role=textbox');
    expect(request.context).toContain('[e10] button role=switch label="Invite team"');
    expect(request.context).not.toContain('prefilled@example.com');
    expect(request.context).not.toContain('super-secret-password');

    await model.initialize();
    const response = await model.generate(request);

    expect(response.text).toContain('Fill out the form');
    expect(model.generationCalls).toBe(1);
  } finally {
    (globalThis as { chrome?: typeof chrome }).chrome = originalChrome;
  }
});

test('regenerates live snapshot-local ids on a new extraction', async () => {
  const page = await browserManager.getPage();
  const controller = extensionController;
  const originalChrome = (globalThis as { chrome?: typeof chrome }).chrome;

  try {
    (globalThis as { chrome: typeof chrome }).chrome = {
      tabs: {
        query: async () => [{ id: 1 }],
      } as unknown as typeof chrome.tabs,
      runtime: {
        sendMessage: async () => {
          const snapshot = await page.evaluate(extractDOMSnapshot, {
            attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE,
          });

          return {
            ok: true,
            snapshot,
          };
        },
      } as unknown as typeof chrome.runtime,
    } as typeof chrome;

    const firstSnapshot = await controller.extractDOMSnapshot();

    await page.evaluate(() => {
      const panel = document.querySelector('.panel');
      if (!panel) {
        return;
      }

      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Prepended action';
      panel.prepend(button);
    });

    const secondSnapshot = await controller.extractDOMSnapshot();

    expect(firstSnapshot.snapshotId).toBe('s1');
    expect(secondSnapshot.snapshotId).toBe('s2');
    expect(firstSnapshot.elements[0].id).toBe('e1');
    expect(secondSnapshot.elements[0].id).toBe('e1');
    expect(secondSnapshot.elements[0]).toMatchObject({
      tag: 'button',
      text: 'Prepended action',
      role: 'button',
    });
    expect(secondSnapshot.elements[1].id).toBe('e2');

    const liveFirst = await page.locator('[data-browser-interactive-id="e1"]').textContent();
    expect(liveFirst).toBe('Prepended action');
  } finally {
    (globalThis as { chrome?: typeof chrome }).chrome = originalChrome;
  }
});
