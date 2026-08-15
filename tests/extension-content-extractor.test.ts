import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { BrowserManager } from '../src/browser';
import { ExtensionController } from '../src/sidepanel/ExtensionController';
import { extractContentSnapshot } from '../src/content/content-extractor';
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
  pageUrl = `${server.url}/test-pages/content-extractor.html`;
});

beforeEach(async () => {
  const page = await browserManager.getPage();
  await page.goto(pageUrl);
});

afterAll(async () => {
  await browserManager.close();
  await server.close();
});

test('extracts a ContentSnapshot through EXTRACT_CONTENT', async () => {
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
            type: 'EXTRACT_CONTENT',
            tabId: 1,
          });

          const snapshot = await page.evaluate(extractContentSnapshot);

          return {
            ok: true,
            snapshot,
          };
        },
      } as unknown as typeof chrome.runtime,
    } as typeof chrome;

    const snapshot = await extensionController.extractContentSnapshot();

    expect(snapshot.snapshotId).toBe('s1');
    expect(snapshot.url).toBe(pageUrl);
    expect(snapshot.title).toBe('Content Extractor Fixture');
    expect(snapshot.description).toBe('A fixture page used to verify semantic content extraction.');
    expect(() => structuredClone(snapshot)).not.toThrow();

    expect(snapshot.blocks[0]).toMatchObject({
      id: 'b1',
      type: 'heading',
      text: 'Understanding Semantic Extraction',
      level: 1,
    });
    expect(snapshot.blocks.some((block) => block.type === 'paragraph')).toBe(true);
    expect(snapshot.blocks.some((block) => block.type === 'list')).toBe(true);
    expect(snapshot.blocks.some((block) => block.type === 'table')).toBe(true);
    expect(snapshot.blocks.some((block) => block.type === 'quote')).toBe(true);
  } finally {
    (globalThis as { chrome?: typeof chrome }).chrome = originalChrome;
  }
});
