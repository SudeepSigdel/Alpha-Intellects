import { expect, test } from 'vitest';

import { buildContentModelRequest, pageContentToContext } from '../../src/model/ContentContextAdapter';
import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';

const snapshot: PageContentSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/article',
  title: 'Example "Article"',
  blocks: [
    { id: 'c1', type: 'heading', level: 1, text: 'Introduction' },
    { id: 'c2', type: 'paragraph', text: 'FastAPI is a modern web framework.' },
    { id: 'c3', type: 'list-item', text: 'Automatic docs' },
    { id: 'c4', type: 'list-item', text: 'Type safety' },
    { id: 'c5', type: 'code', text: 'from fastapi import FastAPI' },
    { id: 'c6', type: 'table-row', text: 'Plan | Window' },
  ],
};

test('serializes page content into deterministic model context', () => {
  const context = pageContentToContext(snapshot);

  expect(context).toBe([
    'PAGE',
    'title: "Example \\"Article\\""',
    'url: https://example.com/article',
    '',
    'CONTENT',
    '[c1] HEADING level=1',
    'Introduction',
    '',
    '[c2] PARAGRAPH',
    'FastAPI is a modern web framework.',
    '',
    '[c3] LIST-ITEM',
    'Automatic docs',
    '',
    '[c4] LIST-ITEM',
    'Type safety',
    '',
    '[c5] CODE',
    'from fastapi import FastAPI',
    '',
    '[c6] TABLE-ROW',
    'Plan | Window',
  ].join('\n'));
});

test('builds a valid model request from a page content snapshot', () => {
  const request = buildContentModelRequest('Summarize the page', snapshot);

  expect(request).toEqual({
    task: 'Summarize the page',
    context: pageContentToContext(snapshot),
  });
});

test('handles an empty snapshot', () => {
  const empty: PageContentSnapshot = {
    snapshotId: 's2',
    url: 'https://example.com/empty',
    title: '',
    blocks: [],
  };

  expect(pageContentToContext(empty)).toBe([
    'PAGE',
    'title: ""',
    'url: https://example.com/empty',
    '',
    'CONTENT',
    '(none)',
  ].join('\n'));
});

test('is deterministic for the same snapshot input', () => {
  expect(pageContentToContext(snapshot)).toBe(pageContentToContext(snapshot));
});

