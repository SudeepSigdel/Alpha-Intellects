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

const TARGET_ATTRIBUTE = 'data-browser-target';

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
    const tabId = tabs[0]?.id;
    if (typeof tabId !== 'number') {
      throw new Error('No active tab found');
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
        throw new Error('No response from extension runtime');
      }

      if (!response.ok) {
        throw new Error(response.error ?? 'Unknown script execution failure');
      }

      return response.result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('Receiving end does not exist')) {
        throw new Error(
          'Background worker is not connected. Reload the unpacked extension and verify the dist build is loaded.',
          { cause: error },
        );
      }

      throw error;
    }
  }

  private async sendRuntimeMessage<TRequest, TResponse>(request: TRequest): Promise<TResponse> {
    let response: TResponse | undefined;

    try {
      response = (await chrome.runtime.sendMessage(request)) as TResponse | undefined;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('Receiving end does not exist')) {
        throw new Error(
          'Background worker is not connected. Reload the unpacked extension and verify the dist build is loaded.',
          { cause: error },
        );
      }

      throw error;
    }

    if (!response) {
      throw new Error('No response from extension runtime');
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
