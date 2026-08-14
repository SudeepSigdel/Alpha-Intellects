import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { AttributeTargetResolver, BrowserController, BrowserManager } from '../src/browser';
import { startStaticServer, type StaticServerHandle } from './helpers/static-server';

const repoRoot = resolve(process.cwd());

let server: StaticServerHandle;
let browserManager: BrowserManager;
let controller: BrowserController;
let pageUrl: string;

beforeAll(async () => {
  server = await startStaticServer(repoRoot);
  browserManager = new BrowserManager({
    headless: true,
    reusePage: true,
  });
  controller = new BrowserController(browserManager, new AttributeTargetResolver());
  await browserManager.launch();
  pageUrl = `${server.url}/test-site/index.html`;
});

beforeEach(async () => {
  const navigation = await controller.navigate(pageUrl);
  expect(navigation.success).toBe(true);
});

afterAll(async () => {
  await browserManager.close();
  await server.close();
});

test('browser launches successfully', async () => {
  const manager = new BrowserManager({
    headless: true,
  });

  await manager.launch();
  expect(manager.isLaunched()).toBe(true);
  await manager.close();
  expect(manager.isLaunched()).toBe(false);
});

test('navigation works', async () => {
  const navigation = await controller.navigate(pageUrl);

  expect(navigation).toMatchObject({
    success: true,
    action: 'NAVIGATE',
    value: pageUrl,
  });

  const page = await browserManager.getPage();
  const title = await page.locator('h1').textContent();
  expect(title).toBe('Browser Controller Test Site');
});

test('clicking a button works', async () => {
  const click = await controller.click('test-button');

  expect(click).toMatchObject({
    success: true,
    action: 'CLICK',
    target: 'test-button',
  });

  const page = await browserManager.getPage();
  const status = await page.locator('[data-browser-target="test-click-status"]').textContent();
  expect(status).toContain('Button clicked 1 time');
});

test('typing into an input works', async () => {
  const typing = await controller.type('test-name', 'Ada Lovelace');

  expect(typing).toMatchObject({
    success: true,
    action: 'TYPE',
    target: 'test-name',
    value: 'Ada Lovelace',
  });

  const page = await browserManager.getPage();
  const value = await page.locator('[data-browser-target="test-name"]').inputValue();
  expect(value).toBe('Ada Lovelace');
});

test('selecting an option works', async () => {
  const selection = await controller.select('test-country', 'Nepal');

  expect(selection).toMatchObject({
    success: true,
    action: 'SELECT',
    target: 'test-country',
    value: 'Nepal',
  });

  const page = await browserManager.getPage();
  const value = await page.locator('[data-browser-target="test-country"]').inputValue();
  expect(value).toBe('Nepal');
});

test('scrolling works', async () => {
  const page = await browserManager.getPage();
  const before = await page.evaluate(() => window.scrollY);

  const scroll = await controller.scroll('500');

  expect(scroll).toMatchObject({
    success: true,
    action: 'SCROLL',
    value: '500',
  });

  const after = await page.evaluate(() => window.scrollY);
  expect(after).toBeGreaterThan(before);
});

test('invalid target produces a structured failure', async () => {
  const result = await controller.click('missing-target');

  expect(result).toMatchObject({
    success: false,
    action: 'CLICK',
    target: 'missing-target',
    error: 'Target element was not found',
  });
});

test('invalid action produces a structured failure', async () => {
  const result = await controller.execute({
    action: 'DRAG',
  });

  expect(result).toMatchObject({
    success: false,
    action: 'INVALID',
    error: 'Unsupported action: DRAG',
  });
});

test('browser closes cleanly', async () => {
  const manager = new BrowserManager({
    headless: true,
  });

  await manager.launch();
  expect(manager.isLaunched()).toBe(true);
  await manager.close();
  expect(manager.isLaunched()).toBe(false);
});

test('end-to-end browser flow works', async () => {
  const nameValue = 'Sita Gurung';
  const emailValue = 'sita@example.com';
  const countryValue = 'Nepal';

  expect((await controller.type('test-name', nameValue)).success).toBe(true);
  expect((await controller.type('test-email', emailValue)).success).toBe(true);
  expect((await controller.select('test-country', countryValue)).success).toBe(true);
  expect((await controller.click('test-button')).success).toBe(true);

  const page = await browserManager.getPage();
  const resultText = await page.locator('[data-browser-target="submit-result"]').textContent();

  expect(resultText).toContain(nameValue);
  expect(resultText).toContain(emailValue);
  expect(resultText).toContain(countryValue);
});

