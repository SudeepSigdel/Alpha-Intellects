import { afterEach, expect, test, vi } from 'vitest';

import { CONTENT_ID_ATTRIBUTE } from '../../src/content/content-constants';
import { highlightContentBlocks } from '../../src/content/content-highlighter';

type FakeAttributes = Record<string, string>;

class FakeHTMLElement {
  public readonly nodeType = 1;
  public readonly style = {
    outline: 'initial',
    outlineOffset: '0px',
    backgroundColor: 'transparent',
    boxShadow: 'none',
    transition: 'none',
  };

  public parentElement: FakeHTMLElement | null = null;
  public readonly scrollIntoView = vi.fn();

  constructor(
    public readonly tagName: string,
    private readonly attributes: FakeAttributes = {},
  ) {}

  getAttribute(name: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  removeAttribute(name: string): void {
    delete this.attributes[name];
  }
}

class FakeDocument {
  constructor(private readonly elements: FakeHTMLElement[]) {}

  querySelector(selector: string): FakeHTMLElement | null {
    const match = selector.match(/^\[([^\]=]+)="((?:\\.|[^"])*)"\]$/);
    if (!match) {
      return null;
    }

    const [, attributeName, rawValue] = match;
    const attributeValue = rawValue.replace(/\\(.)/g, '$1');
    return this.elements.find((element) => element.getAttribute(attributeName) === attributeValue) ?? null;
  }
}

const originalDocument = globalThis.document;
const originalHTMLElement = globalThis.HTMLElement;

function installDocument(elements: FakeHTMLElement[]): void {
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.document = new FakeDocument(elements);
  globals.HTMLElement = FakeHTMLElement;
}

afterEach(() => {
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.document = originalDocument;
  globals.HTMLElement = originalHTMLElement;
  vi.useRealTimers();
});

test('highlights resolved content blocks and scrolls the first block into view', () => {
  vi.useFakeTimers();

  const first = new FakeHTMLElement('P', { [CONTENT_ID_ATTRIBUTE]: 'c1' });
  const second = new FakeHTMLElement('P', { [CONTENT_ID_ATTRIBUTE]: 'c2' });
  installDocument([first, second]);

  const result = highlightContentBlocks(['c2', 'c1'], 's1', { highlightDurationMs: 1_000 });

  expect(result).toEqual({
    snapshotId: 's1',
    orderedBlockIds: ['c2', 'c1'],
    highlightedBlockIds: ['c2', 'c1'],
    missingBlockIds: [],
    scrolledBlockId: 'c2',
  });
  expect(second.scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' });
  expect(first.scrollIntoView).not.toHaveBeenCalled();
  expect(second.style.outline).toContain('rgba(245, 158, 11');
  expect(first.style.outline).toContain('rgba(245, 158, 11');
});

test('restores original styles after the temporary highlight window', async () => {
  vi.useFakeTimers();

  const paragraph = new FakeHTMLElement('P', { [CONTENT_ID_ATTRIBUTE]: 'c1' });
  paragraph.style.outline = '1px solid blue';
  paragraph.style.outlineOffset = '3px';
  paragraph.style.backgroundColor = 'rgb(1, 2, 3)';
  paragraph.style.boxShadow = 'none';
  paragraph.style.transition = 'opacity 1s';
  installDocument([paragraph]);

  highlightContentBlocks(['c1'], 's2', { highlightDurationMs: 500 });
  await vi.advanceTimersByTimeAsync(500);

  expect(paragraph.style).toEqual({
    outline: '1px solid blue',
    outlineOffset: '3px',
    backgroundColor: 'rgb(1, 2, 3)',
    boxShadow: 'none',
    transition: 'opacity 1s',
  });
});

test('reports missing block ids without throwing', () => {
  const paragraph = new FakeHTMLElement('P', { [CONTENT_ID_ATTRIBUTE]: 'c1' });
  installDocument([paragraph]);

  const result = highlightContentBlocks(['c1', 'c99'], 's3');

  expect(result).toEqual({
    snapshotId: 's3',
    orderedBlockIds: ['c1', 'c99'],
    highlightedBlockIds: ['c1'],
    missingBlockIds: ['c99'],
    scrolledBlockId: 'c1',
  });
});
