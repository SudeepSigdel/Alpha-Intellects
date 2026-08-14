import { afterEach, expect, test, vi } from 'vitest';

import { planActions } from '../../src/slm/planner';

const originalChrome = (globalThis as { chrome?: unknown }).chrome;

function installChromeMock(runtimeSendMessage: (request: unknown) => Promise<unknown>) {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: {
      query: async () => [{ id: 1 }],
    },
    runtime: {
      sendMessage: runtimeSendMessage,
    },
  };
}

afterEach(() => {
  (globalThis as { chrome?: unknown }).chrome = originalChrome;
  vi.restoreAllMocks();
});

test('returns the planned actions and no domError when extraction succeeds', async () => {
  installChromeMock(async (request) => {
    expect(request).toMatchObject({ type: 'EXTRACT_DOM', tabId: 1 });
    return {
      ok: true,
      snapshot: {
        snapshotId: 's1',
        url: 'https://example.com',
        title: 'Example',
        elements: [],
      },
    };
  });

  const result = await planActions('Fill out the form');

  expect(result.domError).toBeNull();
  expect(result.actions).toHaveLength(4);
  expect(result.actions[0]).toMatchObject({ action: 'TYPE', target: 'test-name' });
});

test('surfaces the DOM extraction error without throwing when the runtime does not respond', async () => {
  installChromeMock(async () => undefined);

  const result = await planActions('Fill out the form');

  expect(result.domError).toContain('The extension did not respond');
  expect(result.actions).toHaveLength(4);
});

test('returns no actions and no domError for an empty goal without touching chrome', async () => {
  const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
  installChromeMock(async () => {
    throw new Error('chrome should not be called');
  });

  const result = await planActions('   ');

  expect(result.actions).toEqual([]);
  expect(result.domError).toBeNull();
  spy.mockRestore();
});

test('surfaces an actionable error when the active tab has no content script', async () => {
  installChromeMock(async () => ({
    ok: false,
    error: 'No response from content script',
  }));

  const result = await planActions('Fill out the form');

  expect(result.domError).toContain('Open a regular webpage in the active tab');
  expect(result.actions).toHaveLength(4);
});
