import { describe, expect, test } from 'vitest';

import { buildContentModeResult } from '../src/content/content-display';
import { renderContentFilterResult } from '../src/content/content-render';
import { classifyPromptMode } from '../src/content/extraction-router';
import type { ContentSnapshot } from '../src/contracts/content-schema';

const snapshot: ContentSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/article',
  title: 'Example Article',
  description: 'A fixture snapshot for the content-display branch.',
  blocks: [
    { id: 'b1', type: 'heading', text: 'Pricing Plans', level: 2 },
    { id: 'b2', type: 'paragraph', text: 'Choose the plan that fits your team size and budget.' },
    { id: 'b3', type: 'list', items: ['Free tier with 100 requests', 'Pro tier with 10,000 requests', 'Enterprise with unlimited requests'] },
    { id: 'b4', type: 'heading', text: 'Getting Started', level: 2 },
    { id: 'b5', type: 'paragraph', text: 'Install the package with npm install alpha-intellects.' },
    { id: 'b6', type: 'table', items: ['Plan | Price | Requests', 'Free | $0 | 100', 'Pro | $29 | 10,000'] },
    { id: 'b7', type: 'quote', text: 'Alpha Intellects is the fastest way to ship.' },
  ],
};

describe('content-display branch', () => {
  test('content prompts produce a content result and never invoke the planner', () => {
    const prompt = 'What is the Pro tier price?';
    expect(classifyPromptMode(prompt)).toBe('CONTENT');

    // buildContentModeResult is the whole deterministic pipeline: extract is
    // done by the caller, this module filters + renders. No SLM planner or
    // browser-action execution exists in this path.
    const result = buildContentModeResult(prompt, snapshot);

    expect(result.mode).toBe('content');
    expect(result.prompt).toBe(prompt);
    expect(result.filter.filtered).toBe(true);
    expect(result.filter.blocks.map((block) => block.id)).toEqual(['b1', 'b3', 'b6']);
    expect(result.displayText).toContain('# Pricing Plans');
    expect(result.displayText).toContain('- Pro tier with 10,000 requests');
    expect(result.displayText).toContain('| Pro | $29 | 10,000 |');
  });

  test('vague content prompts fall back to the broader content tree', () => {
    const prompt = 'Summarize this page';
    expect(classifyPromptMode(prompt)).toBe('CONTENT');

    const result = buildContentModeResult(prompt, snapshot);

    expect(result.filter.filtered).toBe(false);
    expect(result.filter.reason).toBe('prompt is too vague or broad');
    expect(result.filter.blocks).toBe(snapshot.blocks);
    expect(result.displayText).toContain('# Pricing Plans');
    expect(result.displayText).toContain('# Getting Started');
  });

  test('content-mode output is deterministic and serializable', () => {
    const result = buildContentModeResult('What is the Pro tier price?', snapshot);

    const serialized = structuredClone(result);
    expect(serialized).toEqual(result);
    expect(() => JSON.parse(JSON.stringify(result))).not.toThrow();
  });

  test('an empty block set renders a placeholder', () => {
    const empty = { ...snapshot, blocks: [] };
    const result = buildContentModeResult('Summarize this page', empty);

    expect(result.displayText).toBe('(No matching content was found on this page.)');
  });
});

describe('renderContentFilterResult', () => {
  test('renders every block type deterministically', () => {
    const filter = { snapshotId: 's1', prompt: 'x', filtered: true, blocks: snapshot.blocks };
    const text = renderContentFilterResult(filter);

    expect(text).toContain('## Pricing Plans');
    expect(text).toContain('Choose the plan that fits your team size and budget.');
    expect(text).toContain('- Free tier with 100 requests');
    expect(text).toContain('| Plan | Price | Requests |');
    expect(text).toContain('> Alpha Intellects is the fastest way to ship.');
  });
});
