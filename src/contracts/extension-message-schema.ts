import type { ContentSnapshot } from './content-schema';
import type { DOMSnapshot } from './dom-schema';
import type { PageContentSnapshot } from './page-content-schema';
import type { ContentHighlightResult } from '../content/content-highlighter';

export const EXTENSION_MESSAGE_TYPES = {
  HEALTH_CHECK: 'HEALTH_CHECK',
  EXECUTE_SCRIPT: 'AEGIS_EXECUTE_SCRIPT',
  EXTRACT_DOM: 'EXTRACT_DOM',
  EXTRACT_CONTENT: 'EXTRACT_CONTENT',
  EXTRACT_PAGE_CONTENT: 'EXTRACT_PAGE_CONTENT',
  HIGHLIGHT_CONTENT_BLOCKS: 'HIGHLIGHT_CONTENT_BLOCKS',
} as const;

export type ExtensionMessageType =
  (typeof EXTENSION_MESSAGE_TYPES)[keyof typeof EXTENSION_MESSAGE_TYPES];

export type ExecuteScriptOperation =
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
    }
  | {
      op: 'CLICK_COMPOSE_SEND';
    }
  | {
      op: 'RUN_FORM_SUBMIT';
      attributeName: string;
      targetValue: string;
    }
  | {
      op: 'RUN_EMAIL_COMPOSE';
      recipients: string;
      subject: string;
      message: string;
      send: boolean;
    };

export interface ExecuteScriptRequest {
  type: typeof EXTENSION_MESSAGE_TYPES.EXECUTE_SCRIPT;
  tabId: number;
  operation: ExecuteScriptOperation;
}

export interface ExecuteScriptResponse {
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface HealthCheckRequest {
  type: typeof EXTENSION_MESSAGE_TYPES.HEALTH_CHECK;
}

export interface BackgroundHealthCheckResponse {
  ok: true;
  context: 'background';
  healthy: true;
}

export interface ContentScriptHealthCheckResponse {
  ok: true;
  context: 'content-script';
  healthy: true;
  url: string;
}

export interface ExtractDomRequest {
  type: typeof EXTENSION_MESSAGE_TYPES.EXTRACT_DOM;
  tabId: number;
}

export interface ExtractDomSuccessResponse {
  ok: true;
  snapshot: DOMSnapshot;
}

export interface ExtractDomFailureResponse {
  ok: false;
  error: string;
}

export type ExtractDomResponse = ExtractDomSuccessResponse | ExtractDomFailureResponse;

export interface ExtractContentRequest {
  type: typeof EXTENSION_MESSAGE_TYPES.EXTRACT_CONTENT;
  tabId: number;
}

export interface ExtractContentSuccessResponse {
  ok: true;
  snapshot: ContentSnapshot;
}

export interface ExtractContentFailureResponse {
  ok: false;
  error: string;
}

export type ExtractContentResponse = ExtractContentSuccessResponse | ExtractContentFailureResponse;

export interface ExtractPageContentRequest {
  type: typeof EXTENSION_MESSAGE_TYPES.EXTRACT_PAGE_CONTENT;
  tabId: number;
}

export interface ExtractPageContentSuccessResponse {
  ok: true;
  snapshot: PageContentSnapshot;
}

export interface ExtractPageContentFailureResponse {
  ok: false;
  error: string;
}

export type ExtractPageContentResponse = ExtractPageContentSuccessResponse | ExtractPageContentFailureResponse;

export interface HighlightContentBlocksRequest {
  type: typeof EXTENSION_MESSAGE_TYPES.HIGHLIGHT_CONTENT_BLOCKS;
  tabId: number;
  blockIds: readonly string[];
  snapshotId: string;
  attributeName?: string;
  highlightDurationMs?: number;
}

export interface HighlightContentBlocksSuccessResponse {
  ok: true;
  result: ContentHighlightResult;
}

export interface HighlightContentBlocksFailureResponse {
  ok: false;
  error: string;
}

export type HighlightContentBlocksResponse =
  | HighlightContentBlocksSuccessResponse
  | HighlightContentBlocksFailureResponse;

export type ContentScriptMessage =
  | HealthCheckRequest
  | ExtractDomRequest
  | ExtractContentRequest
  | ExtractPageContentRequest
  | HighlightContentBlocksRequest;
