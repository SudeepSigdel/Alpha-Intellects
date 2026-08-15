import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { BrowserManager } from '../src/browser';
import { ExtensionController } from '../src/sidepanel/ExtensionController';
import { classifyPromptMode } from '../src/content/extraction-router';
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

test('routes a read/summarize instruction to the content extractor', async () => {
  const page = await browserManager.getPage();
  const originalChrome = (globalThis as { chrome?: typeof chrome }).chrome;

  try {
    const extractDomSnapshot = await page.evaluate(() => {
      const snapshot = {
        snapshotId: 's1',
        url: window.location.href,
        title: document.title,
        elements: [],
      };
      return snapshot;
    });

    const extractContentSnapshot = await page.evaluate(() => {
      const snapshot = {
        snapshotId: 's2',
        url: window.location.href,
        title: document.title,
        description: 'A fixture page used to verify semantic content extraction.',
        blocks: [
          { id: 'b1', type: 'heading', text: 'Understanding Semantic Extraction', level: 1 },
          { id: 'b2', type: 'paragraph', text: 'This page demonstrates how meaningful page content is captured.' },
        ],
      };
      return snapshot;
    });

    (globalThis as { chrome: typeof chrome }).chrome = {
      tabs: {
        query: async () => [{ id: 1 }],
      } as unknown as typeof chrome.tabs,
      runtime: {
        sendMessage: async (request: unknown) => {
          const message = request as { type?: string };
          if (message.type === 'EXTRACT_DOM') {
            return { ok: true, snapshot: extractDomSnapshot };
          }
          if (message.type === 'EXTRACT_CONTENT') {
            return { ok: true, snapshot: extractContentSnapshot };
          }
          throw new Error(`Unexpected message type: ${String(message.type)}`);
        },
      } as unknown as typeof chrome.runtime,
    } as typeof chrome;

    expect(classifyPromptMode('summarize this page')).toBe('CONTENT');

    const snapshot = await extensionController.extractContentSnapshot();
    expect(snapshot.snapshotId).toBe('s2');
    expect(snapshot.blocks[0]).toMatchObject({ type: 'heading', text: 'Understanding Semantic Extraction' });
  } finally {
    (globalThis as { chrome?: typeof chrome }).chrome = originalChrome;
  }
});
