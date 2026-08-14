import type { BrowserActionKind, BrowserActionResult, BrowserActionSuccess } from '../browser/types';
import {
  EXTENSION_MESSAGE_TYPES,
  type ExecuteScriptOperation,
  type ExecuteScriptRequest,
  type ExecuteScriptResponse,
  type ExtractDomRequest,
  type ExtractDomResponse,
} from '../contracts/extension-message-schema';
import type { DOMSnapshot } from '../contracts/dom-schema';

const TARGET_ATTRIBUTE = 'data-browser-interactive-id';

const MESSAGE_TIMEOUT_MS = 10_000;

const BACKGROUND_DISCONNECTED_MESSAGE =
  'Background worker is not connected. Reload the unpacked extension and verify the dist build is loaded.';

const NO_RESPONSE_MESSAGE =
  'The extension did not respond. Make sure the extension is loaded, focus a regular webpage, and try again.';

type TabId = number;

export class ExtensionController {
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

      return this.success(action, {
        target: normalizedTarget,
        ...(value !== undefined ? { value } : {}),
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

    if (reason === 'option-not-found') {
      return 'Select option was not found';
    }

    return `${action} action failed in the page context`;
  }

  private async getActiveTabId(): Promise<TabId> {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });

    // The side panel has its own window context, so the active tab of the
    // side panel window may not be the webpage the user is looking at.
    // Fall back to the last focused window when the side panel window is focused.
    if (tabs.length === 0 || typeof tabs[0]?.id !== 'number') {
      const fallback = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const fallbackTabId = fallback[0]?.id;
      if (typeof fallbackTabId === 'number') {
        return fallbackTabId;
      }
    }

    const tabId = tabs[0]?.id;
    if (typeof tabId !== 'number') {
      throw new Error('No active tab found. Focus a regular webpage in the browser window.');
    }

    return tabId;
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
