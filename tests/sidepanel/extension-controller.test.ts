import { afterEach, expect, test, vi } from 'vitest';

import { ExtensionController } from '../../src/sidepanel/ExtensionController';

const originalChrome = (globalThis as { chrome?: unknown }).chrome;

afterEach(() => {
  (globalThis as { chrome?: unknown }).chrome = originalChrome;
  vi.restoreAllMocks();
});

test('falls back to the last focused window when the side panel window has no active tab', async () => {
  let queryCalls = 0;
  (globalThis as { chrome: unknown }).chrome = {
    tabs: {
      query: async (queryInfo: chrome.tabs.QueryInfo) => {
        queryCalls += 1;
        if (queryInfo.currentWindow) {
          return [];
        }
        return [{ id: 42 }];
      },
    },
    runtime: {
      sendMessage: async (request: unknown) => {
        expect(request).toMatchObject({ type: 'EXTRACT_DOM', tabId: 42 });
        return {
          ok: true,
          snapshot: {
            snapshotId: 's1',
            url: 'https://example.com',
            title: 'Example',
            elements: [],
          },
        };
      },
    },
  };

  const controller = new ExtensionController();
  const snapshot = await controller.extractDOMSnapshot();

  expect(snapshot.snapshotId).toBe('s1');
  expect(queryCalls).toBe(2);
});

test('throws an actionable error when no active tab can be found', async () => {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: {
      query: async () => [],
    },
    runtime: {
      sendMessage: async () => {
        throw new Error('chrome.runtime.sendMessage should not be called');
      },
    },
  };

  const controller = new ExtensionController();

  await expect(controller.extractDOMSnapshot()).rejects.toThrow(
    'Focus a regular webpage in the browser window',
  );
});

test('throws an actionable error when the runtime resolves with no response', async () => {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: {
      query: async () => [{ id: 1 }],
    },
    runtime: {
      sendMessage: async () => undefined,
    },
  };

  const controller = new ExtensionController();

  await expect(controller.extractDOMSnapshot()).rejects.toThrow(
    'The extension did not respond',
  );
});

test('throws an actionable error when the message times out', async () => {
  vi.useFakeTimers();
  try {
    (globalThis as { chrome: unknown }).chrome = {
      tabs: {
        query: async () => [{ id: 1 }],
      },
      runtime: {
        sendMessage: async () => new Promise(() => {}),
      },
    };

    const controller = new ExtensionController();
    const pending = controller.extractDOMSnapshot().catch((error: Error) => error);

    await vi.advanceTimersByTimeAsync(10_001);

    const error = await pending;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('The extension did not respond');
  } finally {
    vi.useRealTimers();
  }
});
