import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import {
  AttributeTargetResolver,
  BrowserController,
  BrowserManager,
  InteractiveDOMExtractor,
  INTERACTIVE_DOM_ID_ATTRIBUTE,
  PageContentExtractor,
} from '../../src/browser';
import { CONTENT_ID_ATTRIBUTE } from '../../src/content/content-constants';
import { startStaticServer, type StaticServerHandle } from '../helpers/static-server';

const repoRoot = resolve(process.cwd());

let server: StaticServerHandle;
let browserManager: BrowserManager;
let controller: BrowserController;
let interactiveExtractor: InteractiveDOMExtractor;
let contentExtractor: PageContentExtractor;
let pageUrl: string;

beforeAll(async () => {
  server = await startStaticServer(repoRoot);
  browserManager = new BrowserManager({
    headless: true,
    reusePage: true,
  });
  controller = new BrowserController(browserManager, new AttributeTargetResolver());
  interactiveExtractor = new InteractiveDOMExtractor();
  contentExtractor = new PageContentExtractor();
  await browserManager.launch();
  pageUrl = `${server.url}/test-pages/page-content-understanding.html`;
});

beforeEach(async () => {
  const navigation = await controller.navigate(pageUrl);
  expect(navigation.success).toBe(true);
});

afterAll(async () => {
  await browserManager.close();
  await server.close();
});

test('extracts page content and preserves interactive ids on the live DOM', async () => {
  const page = await browserManager.getPage();

  const interactiveSnapshot = await interactiveExtractor.extract(page);
  const firstInteractiveIds = interactiveSnapshot.elements.map((element) => element.id);

  expect(interactiveSnapshot.elements.map((element) => element.tag)).toEqual(['a', 'a', 'button', 'a']);
  expect(firstInteractiveIds).toEqual(['e1', 'e2', 'e3', 'e4']);

  const contentSnapshot = await contentExtractor.extract(page);

  expect(contentSnapshot.snapshotId).toBe('s1');
  expect(contentSnapshot.url).toBe(pageUrl);
  expect(contentSnapshot.title).toBe('Page Content Fixture');
  expect(contentSnapshot.blocks.map((block) => block.type)).toEqual([
    'heading',
    'paragraph',
    'heading',
    'paragraph',
    'heading',
    'list-item',
    'list-item',
    'code',
    'table-row',
    'table-row',
    'table-row',
    'paragraph',
  ]);
  expect(contentSnapshot.blocks.map((block) => block.id)).toEqual([
    'c1',
    'c2',
    'c3',
    'c4',
    'c5',
    'c6',
    'c7',
    'c8',
    'c9',
    'c10',
    'c11',
    'c12',
  ]);

  expect(await page.locator('[data-browser-target="page-content-button"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE)).toBe('e3');
  expect(await page.locator('[data-browser-target="page-content-link"]').getAttribute(INTERACTIVE_DOM_ID_ATTRIBUTE)).toBe('e4');
  expect(await page.locator('[data-browser-target="page-content-button"]').getAttribute(CONTENT_ID_ATTRIBUTE)).toBeNull();
  expect(await page.locator('[data-browser-target="page-content-link"]').getAttribute(CONTENT_ID_ATTRIBUTE)).toBeNull();

  expect(await page.locator('h1').getAttribute(CONTENT_ID_ATTRIBUTE)).toBe('c1');
  expect(await page.locator('p').first().getAttribute(CONTENT_ID_ATTRIBUTE)).toBe('c2');
  expect(await page.locator('table tr').first().getAttribute(CONTENT_ID_ATTRIBUTE)).toBe('c9');
});

test('regenerates content ids on a subsequent extraction', async () => {
  const page = await browserManager.getPage();

  const firstSnapshot = await contentExtractor.extract(page);
  const secondSnapshot = await contentExtractor.extract(page);

  expect(firstSnapshot.blocks.map((block) => block.id)).toEqual(secondSnapshot.blocks.map((block) => block.id));
  expect(secondSnapshot.snapshotId).toBe('s2');
  expect(secondSnapshot.blocks[0].id).toBe('c1');
});
