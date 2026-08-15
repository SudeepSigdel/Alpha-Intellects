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

test('navigates to an explicit URL and waits for the tab to finish loading', async () => {
  const update = vi.fn(async () => undefined);
  let getCalls = 0;
  (globalThis as { chrome: unknown }).chrome = {
    tabs: {
      query: async () => [{ id: 7 }],
      update,
      get: async () => {
        getCalls += 1;
        if (getCalls === 1) return { id: 7, status: 'complete', url: 'https://example.com/start' };
        return getCalls === 2
          ? { id: 7, status: 'loading', url: 'https://example.com/form' }
          : { id: 7, status: 'complete', url: 'https://example.com/form' };
      },
    },
    runtime: { sendMessage: async () => undefined },
  };

  const controller = new ExtensionController();
  const result = await controller.navigateAndWait('https://example.com/form');

  expect(update).toHaveBeenCalledWith(7, { url: 'https://example.com/form' });
  expect(result).toEqual({ success: true, action: 'NAVIGATE', value: 'https://example.com/form' });
  expect(getCalls).toBeGreaterThanOrEqual(2);
});




test('does not reload the active Gmail SPA when only the compose hash differs', async () => {
  const update = vi.fn(async () => undefined);
  (globalThis as { chrome: unknown }).chrome = {
    tabs: {
      query: async () => [{ id: 8 }],
      update,
      get: async () => ({
        id: 8,
        status: 'complete',
        url: 'https://mail.google.com/mail/u/0/#sent?compose=current-draft',
      }),
    },
    runtime: { sendMessage: async () => undefined },
  };

  const controller = new ExtensionController();
  await expect(controller.navigateAndWait(
    'https://mail.google.com/mail/u/0/#inbox?compose=new-draft',
  )).resolves.toEqual({
    success: true,
    action: 'NAVIGATE',
    value: 'https://mail.google.com/mail/u/0/#sent?compose=current-draft',
  });
  expect(update).not.toHaveBeenCalled();
});

test('uses one atomic compose operation for recipient, subject, body, and Send', async () => {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: { query: async () => [{ id: 9 }] },
    runtime: {
      sendMessage: async (request: unknown) => {
        expect(request).toMatchObject({
          type: 'AEGIS_EXECUTE_SCRIPT',
          tabId: 9,
          operation: {
            op: 'RUN_EMAIL_COMPOSE',
            recipients: 'recipient@example.com',
            subject: 'Subject',
            message: 'Body',
            send: true,
          },
        });
        return { ok: true, result: { ok: true } };
      },
    },
  };

  const controller = new ExtensionController();
  await expect(controller.composeEmail({
    recipients: 'recipient@example.com',
    subject: 'Subject',
    message: 'Body',
    send: true,
  })).resolves.toEqual({ success: true, action: 'CLICK' });
});

test('maps an atomic Gmail recipient failure to an actionable message', async () => {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: { query: async () => [{ id: 9 }] },
    runtime: {
      sendMessage: async () => ({
        ok: true,
        result: { ok: false, reason: 'recipient-not-committed' },
      }),
    },
  };

  const controller = new ExtensionController();
  await expect(controller.composeEmail({
    recipients: 'invalid-recipient',
    subject: 'Subject',
    message: 'Body',
    send: true,
  })).resolves.toMatchObject({
    success: false,
    action: 'CLICK',
    error: 'Recipient address was not accepted by the mail composer',
  });
});

test('uses the confirmed form-submit page operation', async () => {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: { query: async () => [{ id: 11 }] },
    runtime: {
      sendMessage: async (request: unknown) => {
        expect(request).toMatchObject({
          type: 'AEGIS_EXECUTE_SCRIPT',
          tabId: 11,
          operation: {
            op: 'RUN_FORM_SUBMIT',
            attributeName: 'data-browser-interactive-id',
            targetValue: 'e7',
          },
        });
        return { ok: true, result: { ok: true } };
      },
    },
  };

  const controller = new ExtensionController();
  await expect(controller.submitForm('e7')).resolves.toEqual({
    success: true,
    action: 'CLICK',
    target: 'e7',
  });
});

test('does not report form submission when the page does not confirm it', async () => {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: { query: async () => [{ id: 11 }] },
    runtime: {
      sendMessage: async () => ({
        ok: true,
        result: { ok: false, reason: 'submission-not-confirmed' },
      }),
    },
  };

  const controller = new ExtensionController();
  await expect(controller.submitForm('e7')).resolves.toMatchObject({
    success: false,
    action: 'CLICK',
    error: 'Submit was clicked, but the page did not confirm that the form was accepted',
  });
});

test('uses the dedicated compose-send operation and reports confirmed success', async () => {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: { query: async () => [{ id: 9 }] },
    runtime: {
      sendMessage: async (request: unknown) => {
        expect(request).toMatchObject({
          type: 'AEGIS_EXECUTE_SCRIPT',
          tabId: 9,
          operation: { op: 'CLICK_COMPOSE_SEND' },
        });
        return { ok: true, result: { ok: true } };
      },
    },
  };

  const controller = new ExtensionController();
  await expect(controller.sendComposeEmail()).resolves.toEqual({ success: true, action: 'CLICK' });
});

test('reports when the compose Send click is not confirmed', async () => {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: { query: async () => [{ id: 9 }] },
    runtime: {
      sendMessage: async () => ({ ok: true, result: { ok: false, reason: 'send-not-confirmed' } }),
    },
  };

  const controller = new ExtensionController();
  await expect(controller.sendComposeEmail()).resolves.toMatchObject({
    success: false,
    action: 'CLICK',
    error: 'Send was clicked but the compose dialog did not close',
  });
});

test('binds a run to the currently active webpage without requiring a URL input', async () => {
  const requests: unknown[] = [];
  let activeTabId = 21;
  (globalThis as { chrome: unknown }).chrome = {
    tabs: {
      query: async () => [{
        id: activeTabId,
        url: activeTabId === 21 ? 'https://example.com/form' : 'https://example.com/other',
        title: activeTabId === 21 ? 'Registration form' : 'Other page',
      }],
    },
    runtime: {
      sendMessage: async (request: unknown) => {
        requests.push(request);
        return {
          ok: true,
          snapshot: {
            snapshotId: 's-bound',
            url: 'https://example.com/form',
            title: 'Registration form',
            elements: [],
          },
        };
      },
    },
  };

  const controller = new ExtensionController();
  await expect(controller.bindToActivePage()).resolves.toEqual({
    tabId: 21,
    url: 'https://example.com/form',
    title: 'Registration form',
  });

  // Simulate the user focusing another tab while the run is in progress.
  activeTabId = 22;
  await controller.extractDOMSnapshot();

  expect(requests[0]).toMatchObject({ type: 'EXTRACT_DOM', tabId: 21 });
});

test('rejects browser-internal pages when selecting the current webpage', async () => {
  (globalThis as { chrome: unknown }).chrome = {
    tabs: {
      query: async () => [{ id: 5, url: 'chrome://extensions/', title: 'Extensions' }],
    },
    runtime: { sendMessage: async () => undefined },
  };

  const controller = new ExtensionController();
  await expect(controller.bindToActivePage()).rejects.toThrow(
    'AegisWeb cannot control chrome: pages',
  );
});
