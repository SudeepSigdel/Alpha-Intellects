import type {
  ContentScriptMessage,
  ContentScriptHealthCheckResponse,
  ExtractContentResponse,
  ExtractDomResponse,
  ExtractDomSuccessResponse,
  ExtractPageContentResponse,
  ExtractPageContentSuccessResponse,
  HighlightContentBlocksRequest,
  HighlightContentBlocksResponse,
  HighlightContentBlocksSuccessResponse,
} from '../contracts/extension-message-schema';
import { EXTENSION_MESSAGE_TYPES } from '../contracts/extension-message-schema';
import { extractContentSnapshot } from './content-extractor';
import { highlightContentBlocks } from './content-highlighter';
import { extractDOMSnapshot } from './dom-parser';
import { extractPageContentSnapshot } from './page-content-parser';

function isMessageType(message: unknown, type: ContentScriptMessage['type']): boolean {
  return Boolean(message) && typeof message === 'object' && (message as { type?: unknown }).type === type;
}

function buildExtractDomResponse(): ExtractDomSuccessResponse {
  return {
    ok: true,
    snapshot: extractDOMSnapshot(),
  };
}

function buildExtractContentResponse(): ExtractContentResponse {
  return {
    ok: true,
    snapshot: extractContentSnapshot(),
  };
}

function buildExtractPageContentResponse(): ExtractPageContentSuccessResponse {
  return {
    ok: true,
    snapshot: extractPageContentSnapshot(),
  };
}

function buildHealthCheckResponse(): ContentScriptHealthCheckResponse {
  return {
    ok: true,
    context: 'content-script',
    healthy: true,
    url: window.location.href,
  };
}

function buildHighlightContentBlocksResponse(message: HighlightContentBlocksResponse): HighlightContentBlocksResponse {
  return message;
}

export function handleContentScriptMessage(
  message: unknown,
): ExtractDomResponse | ExtractContentResponse | ExtractPageContentResponse | HighlightContentBlocksResponse | ContentScriptHealthCheckResponse {
  if (isMessageType(message, EXTENSION_MESSAGE_TYPES.EXTRACT_DOM)) {
    return buildExtractDomResponse();
  }

  if (isMessageType(message, EXTENSION_MESSAGE_TYPES.EXTRACT_CONTENT)) {
    return buildExtractContentResponse();
  }

  if (isMessageType(message, EXTENSION_MESSAGE_TYPES.EXTRACT_PAGE_CONTENT)) {
    return buildExtractPageContentResponse();
  }

  if (isMessageType(message, EXTENSION_MESSAGE_TYPES.HIGHLIGHT_CONTENT_BLOCKS)) {
    try {
      const highlightMessage = message as HighlightContentBlocksRequest;
      const result = highlightContentBlocks(highlightMessage.blockIds, highlightMessage.snapshotId, {
        attributeName: highlightMessage.attributeName,
        highlightDurationMs: highlightMessage.highlightDurationMs,
      });
      const response: HighlightContentBlocksSuccessResponse = {
        ok: true,
        result,
      };
      return buildHighlightContentBlocksResponse(response);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown highlight error',
      };
    }
  }

  if (isMessageType(message, EXTENSION_MESSAGE_TYPES.HEALTH_CHECK)) {
    return buildHealthCheckResponse();
  }

  return {
    ok: false,
    error: 'Unsupported content-script message',
  };
}

export function registerContentScriptMessageListener(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) {
    return;
  }

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    const response = handleContentScriptMessage(message);
    sendResponse(response);
    return true;
  });
}
