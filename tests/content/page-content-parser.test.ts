import { afterEach, expect, test } from 'vitest';

import { CONTENT_ID_ATTRIBUTE } from '../../src/content/content-constants';
import { extractPageContentSnapshot } from '../../src/content/page-content-parser';

type FakeNode = FakeElement | FakeText;

interface FakeText {
  nodeType: 3;
  nodeValue: string;
  parentElement: FakeElement | null;
}

interface FakeElement {
  nodeType: 1;
  tagName: string;
  parentElement: FakeElement | null;
  childNodes: FakeNode[];
  attributes: Record<string, string>;
  hidden?: boolean;
  style?: {
    display?: string;
    visibility?: string;
  };
  ownerDocument: FakeDocument;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getClientRects(): Array<Record<string, never>>;
  children: FakeElement[];
}

interface FakeDocument {
  body: FakeElement | null;
  documentElement: FakeElement | null;
  title: string;
  location: {
    href: string;
  };
  defaultView: {
    getComputedStyle(element: FakeElement): {
      display: string;
      visibility: string;
    };
  };
}

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;
const originalNode = globalThis.Node;

function text(value: string): FakeText {
  return {
    nodeType: 3,
    nodeValue: value,
    parentElement: null,
  };
}

function element(
  doc: FakeDocument,
  tagName: string,
  options: {
    attrs?: Record<string, string>;
    hidden?: boolean;
    style?: {
      display?: string;
      visibility?: string;
    };
    visible?: boolean;
  } = {},
  children: FakeNode[] = [],
): FakeElement {
  const attrs = { ...(options.attrs ?? {}) };
  const node: FakeElement = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    parentElement: null,
    childNodes: [],
    attributes: attrs,
    hidden: options.hidden,
    style: options.style,
    ownerDocument: doc,
    getAttribute(name: string): string | null {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    setAttribute(name: string, value: string): void {
      attrs[name] = value;
    },
    removeAttribute(name: string): void {
      delete attrs[name];
    },
    getClientRects(): Array<Record<string, never>> {
      return options.visible === false ? [] : [{}];
    },
    get children(): FakeElement[] {
      return this.childNodes.filter((child): child is FakeElement => child.nodeType === 1);
    },
  };

  node.childNodes = children;
  for (const child of children) {
    child.parentElement = node;
  }

  return node;
}

function createDocument(title: string, href = 'https://example.com/article'): FakeDocument {
  const doc = {
    body: null,
    documentElement: null,
    title,
    location: {
      href,
    },
    defaultView: {
      getComputedStyle(element: FakeElement) {
        return {
          display: element.style?.display ?? 'block',
          visibility: element.style?.visibility ?? 'visible',
        };
      },
    },
  } satisfies FakeDocument;

  return doc;
}

function setDocument(root: FakeElement | null, title = 'Fixture', href = 'https://example.com/article'): FakeDocument {
  const doc = createDocument(title, href);
  const globals = globalThis as unknown as Record<string, unknown>;

  if (root) {
    root.ownerDocument = doc;
    const bind = (node: FakeNode): void => {
      if (node.nodeType !== 1) {
        return;
      }

      node.ownerDocument = doc;
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          child.parentElement = node;
        }
        bind(child);
      }
    };

    bind(root);
    doc.body = root;
    doc.documentElement = root;
  }

  globals.window = {
    location: doc.location,
    getComputedStyle: doc.defaultView.getComputedStyle,
  };
  globals.document = doc;
  globals.Node = {
    ELEMENT_NODE: 1,
    TEXT_NODE: 3,
  };

  return doc;
}

afterEach(() => {
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.window = originalWindow;
  globals.document = originalDocument;
  globals.Node = originalNode;
});

test('extracts headings, paragraphs, lists, code, and tables in document order', () => {
  const doc = createDocument('Content Fixture');
  const root = element(doc, 'body', {}, [
    element(doc, 'h1', {}, [text('Refund Policy')]),
    element(doc, 'p', {}, [text('Customers may request a refund within 30 days.')]),
    element(doc, 'h2', {}, [text('Eligibility')]),
    element(doc, 'ul', {}, [
      element(doc, 'li', {}, [text('Requests must include the order number.')]),
      element(doc, 'li', {}, [text('Processing takes 5 to 7 business days.')]),
    ]),
    element(doc, 'pre', {}, [text('curl https://example.com/api/refunds\n  -H "Authorization: Bearer token"')]),
    element(doc, 'table', {}, [
      element(doc, 'tr', {}, [
        element(doc, 'th', {}, [text('Plan')]),
        element(doc, 'th', {}, [text('Window')]),
      ]),
      element(doc, 'tr', {}, [
        element(doc, 'td', {}, [text('Monthly')]),
        element(doc, 'td', {}, [text('14 days')]),
      ]),
    ]),
  ]);

  setDocument(root, 'Content Fixture');

  const snapshot = extractPageContentSnapshot();

  expect(snapshot.snapshotId).toBe('s1');
  expect(snapshot.blocks).toEqual([
    { id: 'c1', type: 'heading', level: 1, text: 'Refund Policy' },
    { id: 'c2', type: 'paragraph', text: 'Customers may request a refund within 30 days.' },
    { id: 'c3', type: 'heading', level: 2, text: 'Eligibility' },
    { id: 'c4', type: 'list-item', text: 'Requests must include the order number.' },
    { id: 'c5', type: 'list-item', text: 'Processing takes 5 to 7 business days.' },
    { id: 'c6', type: 'code', text: 'curl https://example.com/api/refunds\n  -H "Authorization: Bearer token"' },
    { id: 'c7', type: 'table-row', text: 'Plan | Window' },
    { id: 'c8', type: 'table-row', text: 'Monthly | 14 days' },
  ]);
});

test('normalizes nested markup and whitespace without duplicating text', () => {
  const doc = createDocument('Nested Fixture');
  const root = element(doc, 'body', {}, [
    element(doc, 'h1', {}, [text('Title')]),
    element(doc, 'p', {}, [text('Hello '), element(doc, 'strong', {}, [text('world')]), text('\n  again')]),
  ]);

  setDocument(root, 'Nested Fixture');

  const snapshot = extractPageContentSnapshot();

  expect(snapshot.blocks).toEqual([
    { id: 'c1', type: 'heading', level: 1, text: 'Title' },
    { id: 'c2', type: 'paragraph', text: 'Hello world again' },
  ]);
});

test('excludes hidden, aria-hidden, navigation, and script-like content', () => {
  const doc = createDocument('Visibility Fixture');
  const root = element(doc, 'body', {}, [
    element(doc, 'nav', {}, [
      element(doc, 'p', {}, [text('Navigation should not be extracted.')]),
    ]),
    element(doc, 'script', {}, [text('console.log("ignore");')]),
    element(doc, 'style', {}, [text('body { color: red; }')]),
    element(doc, 'noscript', {}, [text('Fallback text')]),
    element(doc, 'h1', {}, [text('Visible heading')]),
    element(doc, 'p', { hidden: true }, [text('Hidden by attribute')]),
    element(doc, 'p', { attrs: { 'aria-hidden': 'true' } }, [text('Hidden by aria')]),
    element(doc, 'p', { style: { display: 'none' } }, [text('Hidden by display')]),
    element(doc, 'p', { style: { visibility: 'hidden' } }, [text('Hidden by visibility')]),
  ]);

  setDocument(root, 'Visibility Fixture');

  const snapshot = extractPageContentSnapshot();

  expect(snapshot.blocks).toEqual([
    { id: 'c1', type: 'heading', level: 1, text: 'Visible heading' },
  ]);
});

test('regenerates snapshot-local ids and clears old content ids on a fresh extraction', () => {
  const doc = createDocument('Regeneration Fixture');
  const heading = element(doc, 'h1', {}, [text('First title')]);
  const paragraph = element(doc, 'p', {}, [text('First paragraph')]);
  const root = element(doc, 'body', {}, [heading, paragraph]);

  setDocument(root, 'Regeneration Fixture');

  const first = extractPageContentSnapshot();
  expect(first.blocks.map((block) => block.id)).toEqual(['c1', 'c2']);
  expect(heading.getAttribute(CONTENT_ID_ATTRIBUTE)).toBe('c1');
  expect(paragraph.getAttribute(CONTENT_ID_ATTRIBUTE)).toBe('c2');

  const secondParagraph = element(doc, 'p', {}, [text('Inserted paragraph')]);
  root.childNodes.unshift(secondParagraph);
  secondParagraph.parentElement = root;

  const second = extractPageContentSnapshot();
  expect(second.blocks.map((block) => block.id)).toEqual(['c1', 'c2', 'c3']);
  expect(secondParagraph.getAttribute(CONTENT_ID_ATTRIBUTE)).toBe('c1');
  expect(heading.getAttribute(CONTENT_ID_ATTRIBUTE)).toBe('c2');
  expect(paragraph.getAttribute(CONTENT_ID_ATTRIBUTE)).toBe('c3');
});

test('preserves interactive ids while assigning content ids', () => {
  const doc = createDocument('Interactive Fixture');
  const button = element(doc, 'button', { attrs: { 'data-browser-interactive-id': 'e1' } }, [text('Contact support')]);
  const root = element(doc, 'body', {}, [
    element(doc, 'h1', {}, [text('Help center')]),
    button,
  ]);

  setDocument(root, 'Interactive Fixture');

  const snapshot = extractPageContentSnapshot();

  expect(snapshot.blocks).toEqual([
    { id: 'c1', type: 'heading', level: 1, text: 'Help center' },
  ]);
  expect(button.getAttribute('data-browser-interactive-id')).toBe('e1');
  expect(button.getAttribute(CONTENT_ID_ATTRIBUTE)).toBeNull();
});

test('handles empty and minimal pages', () => {
  setDocument(null, 'Empty Fixture');

  const snapshot = extractPageContentSnapshot();

  expect(snapshot).toEqual({
    snapshotId: 's1',
    url: 'https://example.com/article',
    title: 'Empty Fixture',
    blocks: [],
  });
});

test('keeps nested list content deterministic without duplicating parent text', () => {
  const doc = createDocument('Nested List Fixture');
  const root = element(doc, 'body', {}, [
    element(doc, 'ul', {}, [
      element(doc, 'li', {}, [
        text('Parent item '),
        element(doc, 'ul', {}, [
          element(doc, 'li', {}, [text('Child one')]),
          element(doc, 'li', {}, [text('Child two')]),
        ]),
      ]),
    ]),
  ]);

  setDocument(root, 'Nested List Fixture');

  const snapshot = extractPageContentSnapshot();

  expect(snapshot.blocks).toEqual([
    { id: 'c1', type: 'list-item', text: 'Parent item' },
    { id: 'c2', type: 'list-item', text: 'Child one' },
    { id: 'c3', type: 'list-item', text: 'Child two' },
  ]);
});
