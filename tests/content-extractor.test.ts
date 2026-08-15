import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { BrowserManager, InteractiveContentExtractor } from '../src/browser';
import { extractContentSnapshot } from '../src/content/content-extractor';
import { startStaticServer, type StaticServerHandle } from './helpers/static-server';

const repoRoot = resolve(process.cwd());

let server: StaticServerHandle;
let pageUrl: string;
let browserManager: BrowserManager;

beforeAll(async () => {
  server = await startStaticServer(repoRoot);
  browserManager = new BrowserManager({
    headless: true,
    reusePage: true,
  });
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

describe('extractContentSnapshot', () => {
  test('captures metadata and increments snapshot ids', async () => {
    const page = await browserManager.getPage();
    const first = await page.evaluate(extractContentSnapshot);
    const second = await page.evaluate(extractContentSnapshot);

    expect(first.snapshotId).toBe('s1');
    expect(second.snapshotId).toBe('s2');
    expect(first.url).toBe(pageUrl);
    expect(first.title).toBe('Content Extractor Fixture');
    expect(first.description).toBe('A fixture page used to verify semantic content extraction.');
    expect(() => structuredClone(first)).not.toThrow();
  });

  test('extracts headings, paragraphs, lists, quotes, and tables in document order', async () => {
    const page = await browserManager.getPage();
    const snapshot = await page.evaluate(extractContentSnapshot);

    const headingBlocks = snapshot.blocks.filter((block) => block.type === 'heading');
    expect(headingBlocks.map((block) => ({ text: block.text, level: block.level }))).toEqual([
      { text: 'Understanding Semantic Extraction', level: 1 },
      { text: 'How blocks are built', level: 2 },
      { text: 'Reference table', level: 2 },
      { text: 'A deeper detail', level: 3 },
    ]);

    const paragraphBlocks = snapshot.blocks.filter((block) => block.type === 'paragraph');
    expect(paragraphBlocks.length).toBeGreaterThanOrEqual(2);
    expect(paragraphBlocks[0].text).toContain('This page demonstrates how meaningful page content');

    const listBlocks = snapshot.blocks.filter((block) => block.type === 'list');
    expect(listBlocks).toHaveLength(2);
    expect(listBlocks[0].items).toEqual([
      'Headings carry a level',
      'Lists carry their items',
      'Tables carry rendered rows',
    ]);
    expect(listBlocks[1].items).toEqual(['First ordered item', 'Second ordered item']);

    const quoteBlocks = snapshot.blocks.filter((block) => block.type === 'quote');
    expect(quoteBlocks).toHaveLength(1);
    expect(quoteBlocks[0].text).toBe('A good snapshot excludes chrome and keeps the substance.');

    const tableBlocks = snapshot.blocks.filter((block) => block.type === 'table');
    expect(tableBlocks).toHaveLength(1);
    expect(tableBlocks[0].items).toEqual([
      'Term | Definition',
      'Snapshot | Captured page content',
      'Block | Single semantic unit',
    ]);
  });

  test('excludes scripts, styles, hidden content, navigation, and boilerplate', async () => {
    const page = await browserManager.getPage();
    const snapshot = await page.evaluate(extractContentSnapshot);

    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain('__fixtureRan');
    expect(serialized).not.toContain('hidden-by-css');
    expect(serialized).not.toContain('This hidden paragraph must never appear');
    expect(serialized).not.toContain('This CSS-hidden paragraph must never appear');
    expect(serialized).not.toContain('Accept all cookies');
    expect(serialized).not.toContain('Sponsored content');
    expect(serialized).not.toContain('Share on social media');
    expect(serialized).not.toContain('Analytics beacon placeholder');
    expect(serialized).not.toContain('© 2026 AegisWeb');
    expect(serialized).not.toContain('Main navigation');
  });

  test('de-duplicates repeated block text', async () => {
    const page = await browserManager.getPage();
    await page.evaluate(() => {
      const duplicate = document.createElement('p');
      duplicate.textContent = 'Repeated paragraph for dedup checks.';
      document.body.appendChild(duplicate);
      document.body.appendChild(duplicate.cloneNode(true));
    });

    const snapshot = await page.evaluate(extractContentSnapshot);
    const matches = snapshot.blocks.filter((block) => block.text?.includes('Repeated paragraph for dedup checks'));
    expect(matches).toHaveLength(1);
  });
});

describe('InteractiveContentExtractor', () => {
  test('extracts a content snapshot through the Playwright wrapper', async () => {
    const page = await browserManager.getPage();
    const extractor = new InteractiveContentExtractor();
    const snapshot = await extractor.extract(page);

    expect(snapshot.title).toBe('Content Extractor Fixture');
    expect(snapshot.blocks.some((block) => block.type === 'heading' && block.level === 1)).toBe(true);
    expect(snapshot.blocks.some((block) => block.type === 'table')).toBe(true);
  });
});
