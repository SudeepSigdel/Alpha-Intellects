import type {
  ContentScriptMessage,
  ContentScriptHealthCheckResponse,
  ExtractContentResponse,
  ExtractDomFailureResponse,
  ExtractDomResponse,
  ExtractDomSuccessResponse,
} from '../contracts/extension-message-schema';
import { EXTENSION_MESSAGE_TYPES } from '../contracts/extension-message-schema';
import { extractContentSnapshot } from './content-extractor';
import { extractDOMSnapshot } from './dom-parser';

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

function buildHealthCheckResponse(): ContentScriptHealthCheckResponse {
  return {
    ok: true,
    context: 'content-script',
    healthy: true,
    url: window.location.href,
  };
}

export function handleContentScriptMessage(message: unknown): ExtractDomResponse | ExtractContentResponse | ContentScriptHealthCheckResponse | ExtractDomFailureResponse {
  if (isMessageType(message, EXTENSION_MESSAGE_TYPES.EXTRACT_DOM)) {
    return buildExtractDomResponse();
  }

  if (isMessageType(message, EXTENSION_MESSAGE_TYPES.EXTRACT_CONTENT)) {
    return buildExtractContentResponse();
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
