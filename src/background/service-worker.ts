import {
  EXTENSION_MESSAGE_TYPES,
  type ExecuteScriptRequest,
  type ExtractContentRequest,
  type ExtractContentResponse,
  type ExtractDomRequest,
  type ExtractDomResponse,
  type ExtractPageContentRequest,
  type ExtractPageContentResponse,
  type HighlightContentBlocksRequest,
  type HighlightContentBlocksResponse,
  type HealthCheckRequest,
  type BackgroundHealthCheckResponse,
} from '../contracts/extension-message-schema';
import { clickComposeSendInPage, runEmailComposeInPage, runFormSubmitInPage, runTargetActionInPage } from '../content/page-action';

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

type SnapshotRequest = ExtractDomRequest | ExtractContentRequest | ExtractPageContentRequest | HighlightContentBlocksRequest;

async function requestSnapshotFromTab<TResponse extends { ok: boolean }>(tabId: number, request: SnapshotRequest): Promise<TResponse> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, request)) as TResponse | undefined;

    if (!response) {
      return { ok: false, error: 'No response from content script' } as unknown as TResponse;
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
        } as unknown as TResponse;
      }

      try {
        const retryResponse = (await chrome.tabs.sendMessage(tabId, request)) as TResponse | undefined;

        if (!retryResponse) {
          return { ok: false, error: 'No response from content script' } as unknown as TResponse;
        }

        return retryResponse;
      } catch (retryError) {
        if (isMissingReceivingEndError(retryError)) {
          return {
            ok: false,
            error: 'The active tab has no content script. Reload a regular webpage and try again.',
          } as unknown as TResponse;
        }

        const messageText = retryError instanceof Error ? retryError.message : 'Unknown extraction error';
        return { ok: false, error: messageText } as unknown as TResponse;
      }
    }

    const messageText = error instanceof Error ? error.message : 'Unknown extraction error';
    return { ok: false, error: messageText } as unknown as TResponse;
  }
}

function requestDomSnapshot(tabId: number): Promise<ExtractDomResponse> {
  return requestSnapshotFromTab<ExtractDomResponse>(tabId, {
    type: EXTENSION_MESSAGE_TYPES.EXTRACT_DOM,
    tabId,
  });
}

function requestContentSnapshot(tabId: number): Promise<ExtractContentResponse> {
  return requestSnapshotFromTab<ExtractContentResponse>(tabId, {
    type: EXTENSION_MESSAGE_TYPES.EXTRACT_CONTENT,
    tabId,
  });
}

function requestPageContentSnapshot(tabId: number): Promise<ExtractPageContentResponse> {
  return requestSnapshotFromTab<ExtractPageContentResponse>(tabId, {
    type: EXTENSION_MESSAGE_TYPES.EXTRACT_PAGE_CONTENT,
    tabId,
  });
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const request = message as Partial<ExecuteScriptRequest>;
  const extractRequest = message as Partial<ExtractDomRequest>;
  const extractContentRequest = message as Partial<ExtractContentRequest>;
  const extractPageContentRequest = message as Partial<ExtractPageContentRequest>;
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

  if (extractContentRequest?.type === EXTENSION_MESSAGE_TYPES.EXTRACT_CONTENT) {
    void (async () => {
      try {
        const tabId = extractContentRequest.tabId;
        if (typeof tabId !== 'number') {
          sendResponse({ ok: false, error: 'Invalid extraction request' } satisfies ExtractContentResponse);
          return;
        }

        sendResponse(await requestContentSnapshot(tabId));
      } catch (error) {
        const messageText = error instanceof Error ? error.message : 'Unknown extraction error';
        sendResponse({ ok: false, error: messageText } satisfies ExtractContentResponse);
      }
    })();

    return true;
  }

  if (extractPageContentRequest?.type === EXTENSION_MESSAGE_TYPES.EXTRACT_PAGE_CONTENT) {
    void (async () => {
      try {
        const tabId = extractPageContentRequest.tabId;
        if (typeof tabId !== 'number') {
          sendResponse({ ok: false, error: 'Invalid extraction request' } satisfies ExtractPageContentResponse);
          return;
        }

        sendResponse(await requestPageContentSnapshot(tabId));
      } catch (error) {
        const messageText = error instanceof Error ? error.message : 'Unknown extraction error';
        sendResponse({ ok: false, error: messageText } satisfies ExtractPageContentResponse);
      }
    })();

    return true;
  }

  const highlightRequest = message as Partial<HighlightContentBlocksRequest>;
  if (highlightRequest?.type === EXTENSION_MESSAGE_TYPES.HIGHLIGHT_CONTENT_BLOCKS) {
    void (async () => {
      try {
        const tabId = highlightRequest.tabId;
        if (typeof tabId !== 'number' || !Array.isArray(highlightRequest.blockIds) || typeof highlightRequest.snapshotId !== 'string') {
          sendResponse({ ok: false, error: 'Invalid highlight request' } satisfies HighlightContentBlocksResponse);
          return;
        }

        sendResponse(await requestSnapshotFromTab<HighlightContentBlocksResponse>(tabId, {
          type: EXTENSION_MESSAGE_TYPES.HIGHLIGHT_CONTENT_BLOCKS,
          tabId,
          blockIds: highlightRequest.blockIds,
          snapshotId: highlightRequest.snapshotId,
          attributeName: highlightRequest.attributeName,
          highlightDurationMs: highlightRequest.highlightDurationMs,
        }));
      } catch (error) {
        const messageText = error instanceof Error ? error.message : 'Unknown highlight error';
        sendResponse({ ok: false, error: messageText } satisfies HighlightContentBlocksResponse);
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

      if (operation.op === 'RUN_EMAIL_COMPOSE') {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId },
          func: runEmailComposeInPage,
          args: [{
            recipients: operation.recipients,
            subject: operation.subject,
            message: operation.message,
            send: operation.send,
          }],
        });
        sendResponse({ ok: true, result: result ?? { ok: false, reason: 'missing-result' } });
        return;
      }

      if (operation.op === 'RUN_FORM_SUBMIT') {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId },
          func: runFormSubmitInPage,
          args: [operation.attributeName, operation.targetValue],
        });
        sendResponse({ ok: true, result: result ?? { ok: false, reason: 'missing-result' } });
        return;
      }

      if (operation.op === 'CLICK_COMPOSE_SEND') {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId },
          func: clickComposeSendInPage,
        });
        sendResponse({ ok: true, result: result ?? { ok: false, reason: 'missing-result' } });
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
        func: runTargetActionInPage,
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
