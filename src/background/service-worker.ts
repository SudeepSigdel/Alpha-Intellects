import {
  EXTENSION_MESSAGE_TYPES,
  type ExecuteScriptRequest,
  type ExtractDomRequest,
  type ExtractDomResponse,
  type HealthCheckRequest,
  type BackgroundHealthCheckResponse,
} from '../contracts/extension-message-schema';

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {
      console.error('Failed to enable open-on-action-click side panel behavior');
    });
});

function escapeAttributeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const request = message as Partial<ExecuteScriptRequest>;
  const extractRequest = message as Partial<ExtractDomRequest>;
  const healthCheckRequest = message as Partial<HealthCheckRequest>;

  if (healthCheckRequest?.type === EXTENSION_MESSAGE_TYPES.HEALTH_CHECK) {
    const response: BackgroundHealthCheckResponse = {
      ok: true,
      context: 'background',
      healthy: true,
    };
    sendResponse(response);
    return true;
  }

  if (extractRequest?.type === EXTENSION_MESSAGE_TYPES.EXTRACT_DOM) {
    void (async () => {
      try {
        const tabId = extractRequest.tabId;
        if (typeof tabId !== 'number') {
          sendResponse({ ok: false, error: 'Invalid extraction request' } satisfies ExtractDomResponse);
          return;
        }

        const response = (await chrome.tabs.sendMessage(tabId, {
          type: EXTENSION_MESSAGE_TYPES.EXTRACT_DOM,
          tabId,
        })) as ExtractDomResponse | undefined;

        if (!response) {
          sendResponse({ ok: false, error: 'No response from content script' } satisfies ExtractDomResponse);
          return;
        }

        sendResponse(response);
      } catch (error) {
        const messageText = error instanceof Error ? error.message : 'Unknown extraction error';
        sendResponse({ ok: false, error: messageText } satisfies ExtractDomResponse);
      }
    })();

    return true;
  }

  if (request?.type !== EXTENSION_MESSAGE_TYPES.EXECUTE_SCRIPT) {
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
