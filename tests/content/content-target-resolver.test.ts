import { afterEach, expect, test } from 'vitest';

import { CONTENT_ID_ATTRIBUTE } from '../../src/content/content-constants';
import { resolveContentBlock } from '../../src/content/content-target-resolver';

type FakeAttributes = Record<string, string>;

class FakeHTMLElement {
  public readonly nodeType = 1;
  public readonly style = {};
  public parentElement: FakeHTMLElement | null = null;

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
});

test('resolves a content block by the default content id attribute', () => {
  const heading = new FakeHTMLElement('H1', { [CONTENT_ID_ATTRIBUTE]: 'c1' });
  installDocument([heading]);

  expect(resolveContentBlock('c1')).toBe(heading);
});

test('returns null when the content block does not exist', () => {
  installDocument([]);

  expect(resolveContentBlock('c99')).toBeNull();
});

test('uses the supplied attribute name without mutating interactive ids', () => {
  const interactive = new FakeHTMLElement('BUTTON', {
    'data-browser-interactive-id': 'e1',
    'data-content-id': 'c1',
  });
  installDocument([interactive]);

  expect(resolveContentBlock('c1', { attributeName: 'data-content-id' })).toBe(interactive);
  expect(interactive.getAttribute('data-browser-interactive-id')).toBe('e1');
});

test('does not accept arbitrary selector syntax through the block id', () => {
  const safeElement = new FakeHTMLElement('P', { [CONTENT_ID_ATTRIBUTE]: 'c1' });
  installDocument([safeElement]);

  expect(resolveContentBlock('c1"][data-evil="1')).toBeNull();
  expect(resolveContentBlock('c1')).toBe(safeElement);
});

test('supports a custom content attribute name', () => {
  const paragraph = new FakeHTMLElement('P', { 'data-custom-content-id': 'c42' });
  installDocument([paragraph]);

  expect(resolveContentBlock('c42', { attributeName: 'data-custom-content-id' })).toBe(paragraph);
});
