import type { BrowserActionKind, BrowserActionResult, BrowserActionSuccess } from '../browser/types';
import {
  EXTENSION_MESSAGE_TYPES,
  type ExecuteScriptOperation,
  type ExecuteScriptRequest,
  type ExecuteScriptResponse,
  type ExtractContentRequest,
  type ExtractContentResponse,
  type ExtractDomRequest,
  type ExtractDomResponse,
  type ExtractPageContentRequest,
  type ExtractPageContentResponse,
  type HighlightContentBlocksRequest,
  type HighlightContentBlocksResponse,
} from '../contracts/extension-message-schema';
import type { ContentSnapshot } from '../contracts/content-schema';
import type { DOMSnapshot } from '../contracts/dom-schema';
import type { PageContentSnapshot } from '../contracts/page-content-schema';
import type { ContentHighlightResult } from '../content/content-highlighter';

const TARGET_ATTRIBUTE = 'data-browser-interactive-id';

const MESSAGE_TIMEOUT_MS = 10_000;

const BACKGROUND_DISCONNECTED_MESSAGE =
  'Background worker is not connected. Reload the unpacked extension and verify the dist build is loaded.';

const NO_RESPONSE_MESSAGE =
  'The extension did not respond. Make sure the extension is loaded, focus a regular webpage, and try again.';

type TabId = number;

export interface ActivePageInfo {
  tabId: number;
  url: string;
  title: string;
}

export class ExtensionController {
  private boundTabId: TabId | null = null;

  /**
   * Pins this controller instance to the regular HTTP(S) tab that is active
   * when a run starts. Every subsequent snapshot and action in that run uses
   * the same tab, even if browser focus changes while the workflow is running.
   */
  async bindToActivePage(): Promise<ActivePageInfo> {
    const tab = await this.findActiveTab();
    const tabId = tab.id;
    if (typeof tabId !== 'number') {
      throw new Error('No active webpage was found. Focus the webpage you want AegisWeb to control and try again.');
    }

    const url = typeof tab.url === 'string' ? tab.url : '';
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('The active tab does not expose a valid webpage URL. Focus a regular HTTP or HTTPS webpage and try again.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`AegisWeb cannot control ${parsed.protocol} pages. Focus a regular HTTP or HTTPS webpage and try again.`);
    }

    this.boundTabId = tabId;
    return {
      tabId,
      url: parsed.href,
      title: typeof tab.title === 'string' ? tab.title : '',
    };
  }

  async navigate(value: string): Promise<BrowserActionResult> {
    const url = this.readTrimmedString(value);
    if (!url) {
      return this.failure('NAVIGATE', 'URL is required');
    }

    try {
      const tabId = await this.getActiveTabId();
      await this.updateTab(tabId, { url });
      return this.success('NAVIGATE', { value: url });
    } catch {
      return this.failure('NAVIGATE', 'Could not navigate to the requested URL');
    }
  }

  async navigateAndWait(value: string, timeoutMs = 15_000): Promise<BrowserActionResult> {
    const url = this.readTrimmedString(value);
    if (!url) return this.failure('NAVIGATE', 'URL is required');

    try {
      const tabId = await this.getActiveTabId();
      const currentTab = await chrome.tabs.get(tabId);
      if (typeof currentTab.url === 'string') {
        const currentUrl = new URL(currentTab.url);
        const requestedUrl = new URL(url);
        const sameGmailApp = currentUrl.hostname === 'mail.google.com'
          && requestedUrl.hostname === 'mail.google.com'
          && currentUrl.pathname === requestedUrl.pathname;
        const composeStateIsActive = /(?:[?&#]compose=|compose=new)/i.test(currentTab.url)
          || /(?:[?&#]compose=|compose=new)/i.test(url);
        if ((sameGmailApp && composeStateIsActive) || currentTab.url === url) {
          return this.success('NAVIGATE', { value: currentTab.url });
        }
      }

      await this.updateTab(tabId, { url });
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const tab = await chrome.tabs.get(tabId);
        if (tab.status === 'complete' && typeof tab.url === 'string') {
          return this.success('NAVIGATE', { value: tab.url });
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return this.failure('NAVIGATE', 'Timed out waiting for the destination page to load');
    } catch (error) {
      return this.failure('NAVIGATE', error instanceof Error ? error.message : 'Could not navigate to the requested URL');
    }
  }

  async composeEmail(input: {
    recipients: string;
    subject: string;
    message: string;
    send: boolean;
  }): Promise<BrowserActionResult> {
    try {
      const tabId = await this.getActiveTabId();
      const runResult = (await this.executeInTab(tabId, {
        op: 'RUN_EMAIL_COMPOSE',
        ...input,
      })) as { ok?: boolean; reason?: string } | null;

      if (!runResult?.ok) {
        const messages: Record<string, string> = {
          'compose-button-not-found': 'Compose button was not found',
          'compose-dialog-not-found': 'Mail compose dialog did not become ready',
          'recipient-field-not-found': 'Recipient field was not found in the compose dialog',
          'recipient-required': 'At least one recipient is required',
          'recipient-not-committed': 'Recipient address was not accepted by the mail composer',
          'subject-field-not-found': 'Subject field was not found in the compose dialog',
          'subject-not-set': 'Mail composer did not retain the supplied subject',
          'message-field-not-found': 'Message body was not found in the compose dialog',
          'message-not-set': 'Mail composer did not retain the supplied message',
          'send-button-not-found': 'Enabled Send button was not found in the compose dialog',
          'send-not-confirmed': 'Send was clicked but the compose dialog did not close',
        };
        return this.failure(input.send ? 'CLICK' : 'TYPE', messages[runResult?.reason ?? ''] ?? 'Email compose operation failed');
      }

      return this.success(input.send ? 'CLICK' : 'TYPE');
    } catch (error) {
      return this.failure(input.send ? 'CLICK' : 'TYPE', error instanceof Error ? error.message : 'Email compose operation failed');
    }
  }

  async submitForm(target: string): Promise<BrowserActionResult> {
    const normalizedTarget = this.readTrimmedString(target);
    if (!normalizedTarget) return this.failure('CLICK', 'Submit target is required');
    try {
      const tabId = await this.getActiveTabId();
      const runResult = (await this.executeInTab(tabId, {
        op: 'RUN_FORM_SUBMIT',
        attributeName: TARGET_ATTRIBUTE,
        targetValue: normalizedTarget,
      })) as { ok?: boolean; reason?: string } | null;
      if (!runResult?.ok) {
        if (runResult?.reason === 'missing-target') return this.failure('CLICK', 'Submit control was not found');
        if (runResult?.reason === 'not-editable') return this.failure('CLICK', 'Submit control is disabled');
        if (runResult?.reason === 'submission-not-confirmed') {
          return this.failure('CLICK', 'Submit was clicked, but the page did not confirm that the form was accepted');
        }
        return this.failure('CLICK', 'Form submission could not be confirmed');
      }
      return this.success('CLICK', { target: normalizedTarget });
    } catch (error) {
      return this.failure('CLICK', error instanceof Error ? error.message : 'Form submission failed');
    }
  }

  async sendComposeEmail(): Promise<BrowserActionResult> {
    try {
      const tabId = await this.getActiveTabId();
      const runResult = (await this.executeInTab(tabId, {
        op: 'CLICK_COMPOSE_SEND',
      })) as { ok?: boolean; reason?: string } | null;

      if (!runResult?.ok) {
        const reason = runResult?.reason;
        if (reason === 'compose-dialog-not-found') return this.failure('CLICK', 'Mail compose dialog was not found');
        if (reason === 'send-button-not-found') return this.failure('CLICK', 'Enabled Send button was not found in the compose dialog');
        if (reason === 'send-not-confirmed') return this.failure('CLICK', 'Send was clicked but the compose dialog did not close');
        return this.failure('CLICK', 'Could not send the composed email');
      }

      return this.success('CLICK');
    } catch (error) {
      return this.failure('CLICK', error instanceof Error ? error.message : 'Could not send the composed email');
    }
  }

  async click(target: string): Promise<BrowserActionResult> {
    return this.runTargetedAction('CLICK', target);
  }

  async type(target: string, value: string): Promise<BrowserActionResult> {
    const inputValue = this.readString(value);
    if (inputValue === null) {
      return this.failure('TYPE', 'Value is required');
    }

    return this.runTargetedAction('TYPE', target, inputValue);
  }

  async select(target: string, value: string): Promise<BrowserActionResult> {
    const optionValue = this.readString(value);
    if (optionValue === null) {
      return this.failure('SELECT', 'Value is required');
    }

    return this.runTargetedAction('SELECT', target, optionValue);
  }

  async scroll(value: string | number): Promise<BrowserActionResult> {
    const deltaY = this.readScrollValue(value);
    if (deltaY === null) {
      return this.failure('SCROLL', 'Scroll value must be a number');
    }

    try {
      const tabId = await this.getActiveTabId();
      const result = await this.executeInTab(tabId, {
        op: 'SCROLL',
        deltaY,
      });

      if (!result) {
        return this.failure('SCROLL', 'Could not scroll the page');
      }

      return this.success('SCROLL', { value: String(deltaY) });
    } catch {
      return this.failure('SCROLL', 'Could not scroll the page');
    }
  }

  async extractDOMSnapshot(): Promise<DOMSnapshot> {
    try {
      const tabId = await this.getActiveTabId();
      const response = await this.sendRuntimeMessage<ExtractDomRequest, ExtractDomResponse>({
        type: EXTENSION_MESSAGE_TYPES.EXTRACT_DOM,
        tabId,
      });

      if (!response.ok) {
        if (response.error === 'No response from content script') {
          throw new Error('The active tab has no content script. Open a regular webpage in the active tab and try again.');
        }

        throw new Error(response.error ?? 'Unknown DOM extraction failure');
      }

      return response.snapshot;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown runtime error';
      throw new Error(`Could not extract DOM snapshot: ${message}`, { cause: error });
    }
  }

  async extractContentSnapshot(): Promise<ContentSnapshot> {
    try {
      const tabId = await this.getActiveTabId();
      const response = await this.sendRuntimeMessage<ExtractContentRequest, ExtractContentResponse>({
        type: EXTENSION_MESSAGE_TYPES.EXTRACT_CONTENT,
        tabId,
      });

      if (!response.ok) {
        if (response.error === 'No response from content script') {
          throw new Error('The active tab has no content script. Open a regular webpage in the active tab and try again.');
        }

        throw new Error(response.error ?? 'Unknown content extraction failure');
      }

      return response.snapshot;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown runtime error';
      throw new Error(`Could not extract content snapshot: ${message}`, { cause: error });
    }
  }

  async extractPageContentSnapshot(): Promise<PageContentSnapshot> {
    try {
      const tabId = await this.getActiveTabId();
      const response = await this.sendRuntimeMessage<ExtractPageContentRequest, ExtractPageContentResponse>({
        type: EXTENSION_MESSAGE_TYPES.EXTRACT_PAGE_CONTENT,
        tabId,
      });

      if (!response.ok) {
        if (response.error === 'No response from content script') {
          throw new Error('The active tab has no content script. Open a regular webpage in the active tab and try again.');
        }

        throw new Error(response.error ?? 'Unknown page content extraction failure');
      }

      return response.snapshot;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown runtime error';
      throw new Error(`Could not extract page content snapshot: ${message}`, { cause: error });
    }
  }

  async highlightContentBlocks(blockIds: readonly string[], snapshotId: string): Promise<ContentHighlightResult> {
    try {
      const tabId = await this.getActiveTabId();
      const response = await this.sendRuntimeMessage<HighlightContentBlocksRequest, HighlightContentBlocksResponse>({
        type: EXTENSION_MESSAGE_TYPES.HIGHLIGHT_CONTENT_BLOCKS,
        tabId,
        blockIds,
        snapshotId,
      });

      if (!response.ok) {
        if (response.error === 'No response from content script') {
          throw new Error('The active tab has no content script. Open a regular webpage in the active tab and try again.');
        }

        throw new Error(response.error ?? 'Unknown highlight failure');
      }

      return response.result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown runtime error';
      throw new Error(`Could not highlight page content: ${message}`, { cause: error });
    }
  }

  async close(): Promise<void> {
    return Promise.resolve();
  }

  private async runTargetedAction(
    action: 'CLICK' | 'TYPE' | 'SELECT',
    target: string,
    value?: string,
  ): Promise<BrowserActionResult> {
    const normalizedTarget = this.readTrimmedString(target);
    if (!normalizedTarget) {
      return this.failure(action, 'Target is required');
    }

    try {
      const tabId = await this.getActiveTabId();
      const result = await this.executeInTab(tabId, {
        op: 'HAS_TARGET',
        attributeName: TARGET_ATTRIBUTE,
        targetValue: normalizedTarget,
      });

      if (!result) {
        return this.failure(action, 'Target element was not found', { target: normalizedTarget });
      }

      const runResult = (await this.executeInTab(tabId, {
        op: 'RUN_TARGET_ACTION',
        attributeName: TARGET_ATTRIBUTE,
        targetValue: normalizedTarget,
        mode: action,
        payload: value ?? null,
      })) as { ok?: boolean; reason?: string } | null;

      if (!runResult?.ok) {
        return this.failure(action, this.describeRunFailure(action, runResult?.reason), { target: normalizedTarget });
      }

      const returnedValue = typeof runResult === 'object' && runResult !== null && 'value' in runResult && typeof (runResult as { value?: unknown }).value === 'string'
        ? (runResult as { value: string }).value
        : undefined;
      return this.success(action, {
        target: normalizedTarget,
        ...(returnedValue !== undefined ? { value: returnedValue } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown runtime error';
      return this.failure(action, `Browser action failed: ${message}`, { target: normalizedTarget });
    }
  }

  private describeRunFailure(action: 'CLICK' | 'TYPE' | 'SELECT', reason?: string): string {
    if (reason === 'missing-target') {
      return 'Target element was not found';
    }

    if (reason === 'not-text-input') {
      return 'Target is not a text input or textarea';
    }

    if (reason === 'not-editable') {
      return 'Target input is disabled, read-only, or sensitive';
    }

    if (reason === 'not-select') {
      return 'Target is not a select element';
    }

    if (reason === 'recipient-not-committed') {
      return 'Recipient address was not committed by the mail composer';
    }

    if (reason === 'value-not-retained') {
      return 'The page did not retain the complete typed value';
    }

    if (reason === 'send-not-confirmed') {
      return 'Send was clicked but the mail composer did not confirm completion';
    }

    if (reason === 'option-not-found') {
      return 'Select option was not found';
    }

    return `${action} action failed in the page context`;
  }

  private async findActiveTab(): Promise<chrome.tabs.Tab> {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });

    // The side panel has its own extension context. Fall back to Chrome's last
    // focused browser window if the current window query has no webpage tab.
    if (tabs.length === 0 || typeof tabs[0]?.id !== 'number') {
      const fallback = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (fallback[0] && typeof fallback[0].id === 'number') return fallback[0];
    }

    const tab = tabs[0];
    if (!tab || typeof tab.id !== 'number') {
      throw new Error('No active tab found. Focus a regular webpage in the browser window.');
    }
    return tab;
  }

  private async getActiveTabId(): Promise<TabId> {
    if (this.boundTabId !== null) return this.boundTabId;
    const tab = await this.findActiveTab();
    return tab.id!;
  }

  private async updateTab(tabId: TabId, updateProperties: chrome.tabs.UpdateProperties): Promise<void> {
    await chrome.tabs.update(tabId, updateProperties);
  }

  private async executeInTab(
    tabId: TabId,
    operation: ExecuteScriptOperation,
  ): Promise<unknown> {
    const request: ExecuteScriptRequest = {
      type: EXTENSION_MESSAGE_TYPES.EXECUTE_SCRIPT,
      tabId,
      operation,
    };

    try {
      const response = (await chrome.runtime.sendMessage(request)) as ExecuteScriptResponse | undefined;
      if (!response) {
        throw new Error(NO_RESPONSE_MESSAGE);
      }

      if (!response.ok) {
        throw new Error(response.error ?? 'Unknown script execution failure');
      }

      return response.result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('Receiving end does not exist')) {
        throw new Error(BACKGROUND_DISCONNECTED_MESSAGE, { cause: error });
      }

      throw error;
    }
  }

  private async sendRuntimeMessage<TRequest, TResponse>(request: TRequest): Promise<TResponse> {
    let response: TResponse | undefined;

    try {
      response = (await Promise.race([
        chrome.runtime.sendMessage(request),
        new Promise<undefined>((resolve) => {
          setTimeout(() => resolve(undefined), MESSAGE_TIMEOUT_MS);
        }),
      ])) as TResponse | undefined;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('Receiving end does not exist')) {
        throw new Error(BACKGROUND_DISCONNECTED_MESSAGE, { cause: error });
      }

      throw error;
    }

    if (!response) {
      throw new Error(NO_RESPONSE_MESSAGE);
    }

    return response;
  }

  private success(action: BrowserActionKind, extras: Partial<BrowserActionSuccess> = {}): BrowserActionSuccess {
    return {
      success: true,
      action,
      ...extras,
    };
  }

  private failure(action: BrowserActionKind | 'INVALID', error: string, extras: Record<string, unknown> = {}): BrowserActionResult {
    return {
      success: false,
      action,
      error,
      ...extras,
    } as BrowserActionResult;
  }

  private readTrimmedString(value: unknown): string | null {
    if (typeof value !== 'string') {
      return null;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  private readString(value: unknown): string | null {
    return typeof value === 'string' ? value : null;
  }

  private readScrollValue(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return Math.trunc(value);
    }

    if (typeof value === 'string') {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) {
        return Math.trunc(parsed);
      }
    }

    return null;
  }
}
