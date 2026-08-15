import { describe, expect, test, vi } from 'vitest';

import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import { pageContentToContext } from '../../src/model/ContentContextAdapter';
import { buildSummaryModelRequest, buildSummaryPrompt, generatePageSummary, parsePageSummary } from '../../src/model/content-understanding';
import type { Model } from '../../src/model/types';

const snapshot: PageContentSnapshot = {
  snapshotId: 's1',
  url: 'https://example.com/refunds',
  title: 'Refund Policy',
  blocks: [
    { id: 'c1', type: 'heading', level: 1, text: 'Refund Policy' },
    { id: 'c2', type: 'paragraph', text: 'Customers may request a refund within 30 days.' },
    { id: 'c3', type: 'heading', level: 2, text: 'Eligibility' },
    { id: 'c4', type: 'paragraph', text: 'Annual subscriptions are eligible.' },
  ],
};

const emptySnapshot: PageContentSnapshot = {
  snapshotId: 's-empty',
  url: 'https://example.com/empty',
  title: 'Empty',
  blocks: [],
};

describe('content summary understanding', () => {
  test('builds a deterministic summary prompt with strict output rules', () => {
    const prompt = buildSummaryPrompt(snapshot);

    expect(prompt).toContain('Use only the supplied page content.');
    expect(prompt).toContain('Do not invent facts.');
    expect(prompt).toContain('Do not wrap the response in markdown or code fences.');
    expect(prompt).toContain('sections should only be included when the page naturally contains meaningful sections.');
    expect(prompt).toContain('snapshotId: "s1"');
    expect(prompt).toContain(pageContentToContext(snapshot));
    expect(prompt).toContain('"summary": "Concise page summary."');
  });

  test('builds a deterministic model request for the same snapshot', () => {
    const first = buildSummaryModelRequest(snapshot);
    const second = buildSummaryModelRequest(snapshot);

    expect(first).toEqual(second);
    expect(first.task).toBe('Summarize the visible page content.');
    expect(first.context).toBe(pageContentToContext(snapshot));
    expect(first.prompt).toBe(buildSummaryPrompt(snapshot));
  });

  test('supports empty page snapshots', () => {
    const request = buildSummaryModelRequest(emptySnapshot);

    expect(request.context).toContain('(none)');
    expect(request.prompt).toContain('snapshotId: "s-empty"');
  });

  test('parses and returns a validated page summary from model output', async () => {
    const model: Model = {
      initialize: vi.fn(),
      generate: vi.fn(async () => ({
        text: JSON.stringify({
          version: 1,
          snapshotId: 's1',
          summary: 'The page explains the refund policy and eligibility requirements.',
          keyPoints: [
            'Refund requests must be submitted within 30 days.',
            'Annual subscriptions are eligible for refunds.',
            'Processing usually takes 5 to 7 business days.',
          ],
          sections: [
            {
              title: 'Eligibility',
              summary: 'Annual subscriptions are eligible for refunds.',
            },
          ],
        }),
      })),
      dispose: vi.fn(),
    };

    const result = await generatePageSummary(model, snapshot);

    expect(result).toEqual({
      version: 1,
      snapshotId: 's1',
      summary: 'The page explains the refund policy and eligibility requirements.',
      keyPoints: [
        'Refund requests must be submitted within 30 days.',
        'Annual subscriptions are eligible for refunds.',
        'Processing usually takes 5 to 7 business days.',
      ],
      sections: [
        {
          title: 'Eligibility',
          summary: 'Annual subscriptions are eligible for refunds.',
        },
      ],
    });
    expect(model.generate).toHaveBeenCalledWith(expect.objectContaining({
      task: 'Summarize the visible page content.',
      prompt: buildSummaryPrompt(snapshot),
    }));
  });

  test('rejects malformed, wrapped, or invalid summary output', () => {
    expect(() => parsePageSummary('```json\n{"version":1}\n```', snapshot.snapshotId)).toThrow();
    expect(() => parsePageSummary('not json', snapshot.snapshotId)).toThrow();
    expect(() => parsePageSummary(JSON.stringify({
      version: 2,
      snapshotId: 's1',
      summary: 'Broken',
      keyPoints: ['One'],
    }), snapshot.snapshotId)).toThrow();
    expect(() => parsePageSummary(JSON.stringify({
      version: 1,
      snapshotId: 'wrong',
      summary: 'Broken',
      keyPoints: ['One'],
    }), snapshot.snapshotId)).toThrow();
    expect(() => parsePageSummary(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      summary: 'Broken',
      keyPoints: ['One'],
      extra: true,
    }), snapshot.snapshotId)).toThrow();
    expect(() => parsePageSummary(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      summary: 'Broken',
      keyPoints: ['One'],
      sections: [],
    }), snapshot.snapshotId)).toThrow();
  });

  test('rejects missing summary fields', () => {
    expect(() => parsePageSummary(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      summary: 'Broken',
    }), snapshot.snapshotId)).toThrow();
    expect(() => parsePageSummary(JSON.stringify({
      version: 1,
      snapshotId: 's1',
      keyPoints: ['One'],
    }), snapshot.snapshotId)).toThrow();
  });
});
