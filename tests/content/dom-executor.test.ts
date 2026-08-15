import { beforeEach, describe, expect, test, vi } from 'vitest';

const mockHighlightContentBlocks = vi.fn(() => ({
  snapshotId: 's1',
  orderedBlockIds: ['c2'],
  highlightedBlockIds: ['c2'],
  missingBlockIds: [],
  scrolledBlockId: 'c2',
}));

vi.mock('../../src/content/content-highlighter', () => ({
  highlightContentBlocks: mockHighlightContentBlocks,
}));

describe('content script executor', () => {
  beforeEach(() => {
    mockHighlightContentBlocks.mockClear();
  });

  test('routes highlight requests through the trusted content highlighter', async () => {
    const { handleContentScriptMessage } = await import('../../src/content/dom-executor');

    const response = handleContentScriptMessage({
      type: 'HIGHLIGHT_CONTENT_BLOCKS',
      tabId: 1,
      blockIds: ['c2'],
      snapshotId: 's1',
    });

    expect(mockHighlightContentBlocks).toHaveBeenCalledWith(['c2'], 's1', {
      attributeName: undefined,
      highlightDurationMs: undefined,
    });
    expect(response).toEqual({
      ok: true,
      result: {
        snapshotId: 's1',
        orderedBlockIds: ['c2'],
        highlightedBlockIds: ['c2'],
        missingBlockIds: [],
        scrolledBlockId: 'c2',
      },
    });
  });
});
