import { describe, expect, test } from 'vitest';

import { filterContentByPrompt } from '../src/content/content-filter';
import type { ContentSnapshot } from '../src/contracts/content-schema';

function makeSnapshot(blocks: ContentSnapshot['blocks']): ContentSnapshot {
  return {
    snapshotId: 's1',
    url: 'https://example.com/article',
    title: 'Example Article',
    description: 'A fixture snapshot for filter tests.',
    blocks,
  };
}

const fullSnapshot = makeSnapshot([
  { id: 'b1', type: 'heading', text: 'Pricing Plans', level: 2 },
  { id: 'b2', type: 'paragraph', text: 'Choose the plan that fits your team size and budget.' },
  { id: 'b3', type: 'list', items: ['Free tier with 100 requests', 'Pro tier with 10,000 requests', 'Enterprise with unlimited requests'] },
  { id: 'b4', type: 'heading', text: 'Getting Started', level: 2 },
  { id: 'b5', type: 'paragraph', text: 'Install the package with npm install alpha-intellects.' },
  { id: 'b6', type: 'table', items: ['Plan | Price | Requests', 'Free | $0 | 100', 'Pro | $29 | 10,000'] },
  { id: 'b7', type: 'quote', text: 'Alpha Intellects is the fastest way to ship.' },
  { id: 'b8', type: 'paragraph', text: '[Read the pricing guide](https://example.com/pricing)' },
]);

const boilerplateSnapshot = makeSnapshot([
  { id: 'b1', type: 'heading', text: 'Understanding Semantic Extraction', level: 1 },
  { id: 'b2', type: 'paragraph', text: 'Semantic extraction turns meaningful page content into blocks.' },
  { id: 'b3', type: 'paragraph', text: 'Accept all cookies to continue browsing.' },
  { id: 'b4', type: 'paragraph', text: 'Sign up for our newsletter for the latest updates.' },
  { id: 'b5', type: 'quote', text: 'A good snapshot keeps the semantic substance and drops the chrome.' },
  { id: 'b6', type: 'paragraph', text: '[Sponsored content](https://example.com/sponsored)' },
  { id: 'b7', type: 'paragraph', text: 'Share on social media before it is too late.' },
]);

describe('filterContentByPrompt', () => {
  test('filters a specific prompt down to a small subset', () => {
    const result = filterContentByPrompt(fullSnapshot, 'What is the Pro tier price?');

    expect(result.filtered).toBe(true);
    expect(result.snapshotId).toBe('s1');
    expect(result.prompt).toBe('What is the Pro tier price?');
    expect(result.blocks.map((block) => block.id)).toEqual(['b1', 'b3', 'b6', 'b8']);
  });

  test('falls back to the full tree for a vague prompt', () => {
    const result = filterContentByPrompt(fullSnapshot, 'Summarize this page');

    expect(result.filtered).toBe(false);
    expect(result.blocks).toBe(fullSnapshot.blocks);
    expect(result.reason).toBe('prompt is too vague or broad');
  });

  test('matches headings and paragraphs', () => {
    const result = filterContentByPrompt(fullSnapshot, 'pro pricing');

    expect(result.filtered).toBe(true);
    expect(result.blocks.map((block) => block.id)).toEqual(['b1', 'b3', 'b6', 'b8']);
  });

  test('ignores boilerplate when it does not match the prompt', () => {
    const result = filterContentByPrompt(boilerplateSnapshot, 'semantic extraction');

    expect(result.filtered).toBe(true);
    expect(result.blocks.map((block) => block.id)).toEqual(['b1', 'b2', 'b5']);
    expect(result.blocks.some((block) => block.text?.includes('Sponsored content'))).toBe(false);
    expect(result.blocks.some((block) => block.text?.includes('Share on social media'))).toBe(false);
    expect(result.blocks.some((block) => block.text?.includes('Sign up'))).toBe(false);
  });

  test('deduplicates repeated block text', () => {
    const duplicateSnapshot = makeSnapshot([
      { id: 'b1', type: 'paragraph', text: 'Pro tier pricing includes priority support.' },
      { id: 'b2', type: 'paragraph', text: 'Pro tier pricing includes priority support.' },
      { id: 'b3', type: 'heading', text: 'Pricing Plans', level: 2 },
      { id: 'b4', type: 'paragraph', text: 'The package ships with an install script.' },
    ]);

    const result = filterContentByPrompt(duplicateSnapshot, 'pricing');

    expect(result.filtered).toBe(true);
    expect(result.blocks).toHaveLength(2);
    expect(result.blocks.map((block) => block.id)).toEqual(['b1', 'b3']);
  });

  test('preserves original block order in the output', () => {
    const shuffledSnapshot = makeSnapshot([
      { id: 'b1', type: 'paragraph', text: 'The enterprise plan includes priority support.' },
      { id: 'b2', type: 'heading', text: 'Pricing', level: 2 },
      { id: 'b3', type: 'paragraph', text: 'Pro tier billing happens monthly.' },
      { id: 'b4', type: 'table', items: ['Plan | Price', 'Pro | $29'] },
    ]);

    const result = filterContentByPrompt(shuffledSnapshot, 'pricing');

    expect(result.filtered).toBe(true);
    expect(result.blocks.map((block) => block.id)).toEqual(['b2', 'b4']);
  });

  test('falls back when matches span the whole tree', () => {
    const allMatchSnapshot = makeSnapshot([
      { id: 'b1', type: 'paragraph', text: 'Pro tier pricing includes support.' },
      { id: 'b2', type: 'heading', text: 'Pricing Plans', level: 2 },
      { id: 'b3', type: 'paragraph', text: 'The pro plan prices are competitive.' },
    ]);

    const result = filterContentByPrompt(allMatchSnapshot, 'pricing');

    expect(result.filtered).toBe(false);
    expect(result.blocks).toBe(allMatchSnapshot.blocks);
    expect(result.reason).toBe('matches span the whole tree');
  });

  test('falls back when there are no meaningful matches', () => {
    const result = filterContentByPrompt(fullSnapshot, 'quantum cryptography');

    expect(result.filtered).toBe(false);
    expect(result.blocks).toBe(fullSnapshot.blocks);
    expect(result.reason).toBe('no meaningful matches');
  });

  test('falls back on an empty prompt', () => {
    const result = filterContentByPrompt(fullSnapshot, '   ');

    expect(result.filtered).toBe(false);
    expect(result.blocks).toBe(fullSnapshot.blocks);
    expect(result.reason).toBe('empty prompt');
  });
});
