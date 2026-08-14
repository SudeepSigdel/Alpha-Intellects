import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import {
  AttributeTargetResolver,
  BrowserController,
  BrowserManager,
  InteractiveDOMExtractor,
  InteractiveDOMTargetResolver,
  INTERACTIVE_DOM_ID_ATTRIBUTE,
} from '../src/browser';
import { startStaticServer, type StaticServerHandle } from './helpers/static-server';

const repoRoot = resolve(process.cwd());

let server: StaticServerHandle;
let browserManager: BrowserManager;
let controller: BrowserController;
let extractor: InteractiveDOMExtractor;
let generatedIdResolver: InteractiveDOMTargetResolver;
let pageUrl: string;
let semanticPageUrl: string;

beforeAll(async () => {
  server = await startStaticServer(repoRoot);
  browserManager = new BrowserManager({
    headless: true,
    reusePage: true,
  });
  controller = new BrowserController(browserManager, new AttributeTargetResolver());
  extractor = new InteractiveDOMExtractor();
  generatedIdResolver = new InteractiveDOMTargetResolver();
  await browserManager.launch();
  pageUrl = `${server.url}/test-site/index.html`;
  semanticPageUrl = `${server.url}/test-pages/semantic-dom.html`;
});

beforeEach(async () => {
  const navigation = await controller.navigate(pageUrl);
  expect(navigation.success).toBe(true);
});

afterAll(async () => {
  await browserManager.close();
  await server.close();
});

test('extracts all supported interactive element types', async () => {
  const page = await browserManager.getPage();
  const snapshot = await extractor.extract(page);

  expect(snapshot.elements).toHaveLength(9);
  expect(snapshot.elements.map((element) => element.tag)).toEqual([
    'input',
    'input',
    'input',
    'textarea',
    'select',
    'input',
    'button',
    'button',
    'a',
  ]);
});

test('ignores ordinary non-interactive elements', async () => {
  const page = await browserManager.getPage();
  const snapshot = await extractor.extract(page);
  const tags = snapshot.elements.map((element) => element.tag);

  expect(tags).not.toContain('div');
  expect(tags).not.toContain('p');
  expect(tags).not.toContain('span');
  expect(tags).not.toContain('section');
  expect(tags).not.toContain('img');
});

test('ignores hidden elements', async () => {
  const page = await browserManager.getPage();
  await extractor.extract(page);

  const hiddenInputId = await page.locator('[data-browser-target="test-hidden-input"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);
  const hiddenButtonId = await page.locator('[data-browser-target="test-hidden-button"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);

  expect(hiddenInputId).toBeNull();
  expect(hiddenButtonId).toBeNull();
});

test('correctly handles disabled elements', async () => {
  const page = await browserManager.getPage();
  await extractor.extract(page);

  const disabledButton = page.locator('[data-browser-target="test-disabled-button"]');
  const generatedId = await disabledButton.getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);

  expect(generatedId).toBe('e8');

  const resolved = await generatedIdResolver.resolve(page, generatedId ?? '');
  expect(resolved).not.toBeNull();
  expect(await resolved!.locator.getAttribute('data-browser-target')).toBe('test-disabled-button');
  expect(await resolved!.locator.evaluate((node) => (node instanceof HTMLButtonElement ? node.disabled : false))).toBe(true);
});

test('generates unique IDs', async () => {
  const page = await browserManager.getPage();
  const snapshot = await extractor.extract(page);
  const ids = snapshot.elements.map((element) => element.id);

  expect(ids).toEqual(['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'e9']);
  expect(new Set(ids).size).toBe(ids.length);
});

test('maps generated IDs back to the correct Playwright elements', async () => {
  const page = await browserManager.getPage();
  const snapshot = await extractor.extract(page);
  const expectedTargets = [
    'test-name',
    'test-email',
    'test-password',
    'test-notes',
    'test-country',
    'test-terms',
    'test-button',
    'test-disabled-button',
    'test-help-link',
  ];

  for (const [index, element] of snapshot.elements.entries()) {
    const resolved = await generatedIdResolver.resolve(page, element.id);
    expect(resolved).not.toBeNull();
    expect(await resolved!.locator.getAttribute('data-browser-target')).toBe(expectedTargets[index]);
    expect(await resolved!.locator.evaluate((node) => node.tagName.toLowerCase())).toBe(element.tag);
  }
});

test('extracts elements from the current page after navigation', async () => {
  const navigation = await controller.navigate(
    'data:text/html,' +
      encodeURIComponent(`
        <!doctype html>
        <html lang="en">
          <head>
            <meta charset="utf-8" />
            <title>Navigation Fixture</title>
          </head>
          <body>
            <input data-browser-target="nav-input" type="text" />
            <button data-browser-target="nav-button" type="button">Navigate</button>
            <a data-browser-target="nav-link" href="#next">Next</a>
            <div>Ignore me</div>
          </body>
        </html>
      `),
  );

  expect(navigation.success).toBe(true);

  const page = await browserManager.getPage();
  const snapshot = await extractor.extract(page);

  expect(snapshot.elements).toHaveLength(3);
  expect(snapshot.elements.map((element) => element.tag)).toEqual(['input', 'button', 'a']);
  expect(snapshot.elements.map((element) => element.id)).toEqual(['e1', 'e2', 'e3']);

  const resolved = await generatedIdResolver.resolve(page, 'e2');
  expect(resolved).not.toBeNull();
  expect(await resolved!.locator.getAttribute('data-browser-target')).toBe('nav-button');
});

test('extracts semantic snapshot metadata and structured fields', async () => {
  const navigation = await controller.navigate(semanticPageUrl);
  expect(navigation.success).toBe(true);

  const page = await browserManager.getPage();
  const semanticExtractor = new InteractiveDOMExtractor();
  const snapshot = await semanticExtractor.extract(page);

  expect(snapshot.snapshotId).toBe('s1');
  expect(snapshot.url).toBe(semanticPageUrl);
  expect(snapshot.title).toBe('Semantic DOM Fixture');
  expect(snapshot.elements).toHaveLength(9);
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
  ]);

  const getElement = (id: string) => snapshot.elements.find((element) => element.id === id);

  const emailId = await page.locator('[data-browser-target="semantic-email"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);
  const passwordId = await page.locator('[data-browser-target="semantic-password"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);
  const notesId = await page.locator('[data-browser-target="semantic-notes"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);
  const countryId = await page.locator('[data-browser-target="semantic-country"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);
  const rememberId = await page.locator('[data-browser-target="semantic-remember"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);
  const submitId = await page.locator('[data-browser-target="semantic-submit"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);
  const searchId = await page.locator('[data-browser-target="semantic-search"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);
  const disabledId = await page.locator('[data-browser-target="semantic-disabled"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);
  const linkId = await page.locator('[data-browser-target="semantic-link"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE);

  expect(getElement(emailId ?? '')).toMatchObject({
    id: emailId,
    tag: 'input',
    role: 'textbox',
    label: 'Email address',
    placeholder: 'you@example.com',
    type: 'email',
    name: 'email',
  });
  expect(getElement(emailId ?? '')).not.toHaveProperty('value');

  expect(getElement(passwordId ?? '')).toMatchObject({
    id: passwordId,
    tag: 'input',
    role: 'textbox',
    label: 'Password',
    placeholder: 'Enter your password',
    type: 'password',
    name: 'password',
  });
  expect(getElement(passwordId ?? '')).not.toHaveProperty('value');

  expect(getElement(notesId ?? '')).toMatchObject({
    id: notesId,
    tag: 'textarea',
    role: 'textbox',
    label: 'Notes',
    placeholder: 'Add a short note',
    name: 'notes',
  });
  expect(getElement(notesId ?? '')).not.toHaveProperty('value');

  expect(getElement(countryId ?? '')).toMatchObject({
    id: countryId,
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

  expect(getElement(rememberId ?? '')).toMatchObject({
    id: rememberId,
    tag: 'input',
    role: 'checkbox',
    label: 'Remember me',
    type: 'checkbox',
    name: 'remember',
    checked: true,
  });

  expect(getElement(submitId ?? '')).toMatchObject({
    id: submitId,
    tag: 'button',
    role: 'button',
    text: 'Sign in',
  });

  expect(getElement(searchId ?? '')).toMatchObject({
    id: searchId,
    tag: 'button',
    role: 'button',
    ariaLabel: 'Search',
  });
  expect(getElement(searchId ?? '')).not.toHaveProperty('text');

  expect(getElement(disabledId ?? '')).toMatchObject({
    id: disabledId,
    tag: 'button',
    role: 'button',
    disabled: true,
    text: 'Disabled control',
  });

  expect(getElement(linkId ?? '')).toMatchObject({
    id: linkId,
    tag: 'a',
    role: 'link',
    text: 'Create account',
  });

  expect(await page.locator('[data-browser-target="semantic-hidden-input"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE)).toBeNull();
  expect(await page.locator('[data-browser-target="semantic-hidden-button"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE)).toBeNull();
});

test('generates a new snapshot id on each extraction', async () => {
  const navigation = await controller.navigate(semanticPageUrl);
  expect(navigation.success).toBe(true);

  const page = await browserManager.getPage();
  const semanticExtractor = new InteractiveDOMExtractor();
  const firstSnapshot = await semanticExtractor.extract(page);
  const secondSnapshot = await semanticExtractor.extract(page);

  expect(firstSnapshot.snapshotId).toBe('s1');
  expect(secondSnapshot.snapshotId).toBe('s2');
  expect(secondSnapshot.snapshotId).not.toBe(firstSnapshot.snapshotId);
});
