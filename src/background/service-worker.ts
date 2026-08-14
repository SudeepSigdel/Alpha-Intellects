chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {
      console.error('Failed to enable open-on-action-click side panel behavior');
    });
});

const EXECUTE_SCRIPT_MESSAGE = 'AEGIS_EXECUTE_SCRIPT';

type ExecuteScriptOperation =
  | {
      op: 'SCROLL';
      deltaY: number;
    }
  | {
      op: 'HAS_TARGET';
      attributeName: string;
      targetValue: string;
    }
  | {
      op: 'RUN_TARGET_ACTION';
      attributeName: string;
      targetValue: string;
      mode: 'CLICK' | 'TYPE' | 'SELECT';
      payload: string | null;
    };

interface ExecuteScriptRequest {
  type: typeof EXECUTE_SCRIPT_MESSAGE;
  tabId: number;
  operation: ExecuteScriptOperation;
}

function escapeAttributeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const request = message as Partial<ExecuteScriptRequest>;
  if (request?.type !== EXECUTE_SCRIPT_MESSAGE) {
    return;
  }

  void (async () => {
    try {
      const tabId = request.tabId;
      const operation = request.operation;

      if (typeof tabId !== 'number' || !operation || typeof operation !== 'object') {
        sendResponse({ ok: false, error: 'Invalid execution request' });
        return;
      }

      if (operation.op === 'SCROLL') {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId },
          func: (scrollBy) => {
            window.scrollBy(0, scrollBy);
            return true;
          },
          args: [operation.deltaY],
        });
        sendResponse({ ok: true, result: Boolean(result) });
        return;
      }

      if (operation.op === 'HAS_TARGET') {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId },
          func: (attributeName, targetValue) => {
            const selector = `[${attributeName}="${targetValue}"]`;
            return document.querySelector(selector) !== null;
          },
          args: [operation.attributeName, escapeAttributeValue(operation.targetValue)],
        });
        sendResponse({ ok: true, result: Boolean(result) });
        return;
      }

      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: (attributeName, targetValue, mode, payload) => {
          const selector = `[${attributeName}="${targetValue}"]`;
          const element = document.querySelector(selector);
          if (!element) {
            return { ok: false, reason: 'missing-target' };
          }

          if (mode === 'CLICK') {
            (element as HTMLElement).click();
            return { ok: true };
          }

          if (mode === 'TYPE') {
            if (!(element instanceof HTMLInputElement) && !(element instanceof HTMLTextAreaElement)) {
              return { ok: false, reason: 'not-text-input' };
            }

            element.focus();
            element.value = payload ?? '';
            element.dispatchEvent(new Event('input', { bubbles: true }));
            element.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true };
          }

          if (!(element instanceof HTMLSelectElement)) {
            return { ok: false, reason: 'not-select' };
          }

          const byValue = Array.from(element.options).find((option) => option.value === payload);
          const byLabel = Array.from(element.options).find((option) => option.label === payload);
          const selected = byValue ?? byLabel;
          if (!selected) {
            return { ok: false, reason: 'option-not-found' };
          }

          element.value = selected.value;
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: true };
        },
        args: [
          operation.attributeName,
          escapeAttributeValue(operation.targetValue),
          operation.mode,
          operation.payload,
        ],
      });

      sendResponse({ ok: true, result: result ?? { ok: false, reason: 'missing-result' } });
    } catch (error) {
      const messageText = error instanceof Error ? error.message : 'Unknown scripting error';
      sendResponse({ ok: false, error: messageText });
    }
  })();

  return true;
});
