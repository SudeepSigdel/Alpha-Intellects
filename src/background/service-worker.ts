import {
  EXTENSION_MESSAGE_TYPES,
  type ExecuteScriptRequest,
  type ExtractDomRequest,
  type ExtractDomResponse,
  type HealthCheckRequest,
  type BackgroundHealthCheckResponse,
} from '../contracts/extension-message-schema';

const CONTENT_SCRIPT_FILE = 'content-script.js';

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

function isMissingReceivingEndError(error: unknown): boolean {
  return error instanceof Error && error.message.includes('Receiving end does not exist');
}

async function ensureContentScriptInjected(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: [CONTENT_SCRIPT_FILE],
  });
}

async function requestDomSnapshot(tabId: number): Promise<ExtractDomResponse> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, {
      type: EXTENSION_MESSAGE_TYPES.EXTRACT_DOM,
      tabId,
    })) as ExtractDomResponse | undefined;

    if (!response) {
      return { ok: false, error: 'No response from content script' };
    }

    return response;
  } catch (error) {
    if (isMissingReceivingEndError(error)) {
      try {
        await ensureContentScriptInjected(tabId);
      } catch {
        return {
          ok: false,
          error: 'The active tab has no content script and could not be injected. Reload a regular webpage and try again.',
        };
      }

      try {
        const retryResponse = (await chrome.tabs.sendMessage(tabId, {
          type: EXTENSION_MESSAGE_TYPES.EXTRACT_DOM,
          tabId,
        })) as ExtractDomResponse | undefined;

        if (!retryResponse) {
          return { ok: false, error: 'No response from content script' };
        }

        return retryResponse;
      } catch (retryError) {
        if (isMissingReceivingEndError(retryError)) {
          return {
            ok: false,
            error: 'The active tab has no content script. Reload a regular webpage and try again.',
          };
        }

        const messageText = retryError instanceof Error ? retryError.message : 'Unknown extraction error';
        return { ok: false, error: messageText };
      }
    }

    const messageText = error instanceof Error ? error.message : 'Unknown extraction error';
    return { ok: false, error: messageText };
  }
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

        sendResponse(await requestDomSnapshot(tabId));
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

            if (element.disabled || element.readOnly || element.type === 'password' || element.type === 'file') {
              return { ok: false, reason: 'not-editable' };
            }

            const nextValue = payload ?? '';
            const previousValue = element.value;
            const prototype = element instanceof HTMLInputElement
              ? HTMLInputElement.prototype
              : HTMLTextAreaElement.prototype;
            const valueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;

            element.focus();
            if (valueSetter) valueSetter.call(element, nextValue);
            else element.value = nextValue;

            // React-controlled fields may track the last assigned value. Resetting
            // the tracker makes the bubbled input event observable to React while
            // remaining harmless on ordinary DOM inputs.
            const trackedElement = element as typeof element & {
              _valueTracker?: { setValue: (value: string) => void };
            };
            trackedElement._valueTracker?.setValue(previousValue);

            element.dispatchEvent(new InputEvent('input', {
              bubbles: true,
              composed: true,
              inputType: 'insertText',
              data: nextValue,
            }));
            element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
            element.blur();
            return { ok: element.value === nextValue, value: element.value };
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
