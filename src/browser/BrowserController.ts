import type { Locator, Page } from 'playwright';

import { AttributeTargetResolver, type TargetResolver } from './TargetResolver';
import { BrowserManager } from './BrowserManager';
import type { BrowserActionFailure, BrowserActionKind, BrowserActionResult, BrowserActionSuccess } from './types';

export class BrowserController {
  constructor(
    private readonly browserManager: BrowserManager,
    private readonly targetResolver: TargetResolver = new AttributeTargetResolver(),
  ) {}

  async navigate(value: string): Promise<BrowserActionResult> {
    return this.execute({
      action: 'NAVIGATE',
      value,
    });
  }

  async click(target: string): Promise<BrowserActionResult> {
    return this.execute({
      action: 'CLICK',
      target,
    });
  }

  async type(target: string, value: string): Promise<BrowserActionResult> {
    return this.execute({
      action: 'TYPE',
      target,
      value,
    });
  }

  async select(target: string, value: string): Promise<BrowserActionResult> {
    return this.execute({
      action: 'SELECT',
      target,
      value,
    });
  }

  async scroll(value: string | number): Promise<BrowserActionResult> {
    return this.execute({
      action: 'SCROLL',
      value,
    });
  }

  async execute(input: unknown): Promise<BrowserActionResult> {
    if (!input || typeof input !== 'object') {
      return this.failure('INVALID', 'Action must be an object');
    }

    const record = input as Record<string, unknown>;
    const actionValue = record.action;
    if (typeof actionValue !== 'string') {
      return this.failure('INVALID', 'Action is missing');
    }

    switch (actionValue) {
      case 'CLICK':
        return this.handleTargetedAction('CLICK', record, async (locator) => {
          await locator.click();
        });
      case 'TYPE':
        return this.handleTargetedAction('TYPE', record, async (locator, value) => {
          await locator.fill(value);
        });
      case 'SELECT':
        return this.handleTargetedAction('SELECT', record, async (locator, value) => {
          await locator.selectOption({ label: value }).catch(async () => {
            await locator.selectOption({ value });
          });
        });
      case 'SCROLL':
        return this.handleScrollAction(record);
      case 'NAVIGATE':
        return this.handleNavigateAction(record);
      default:
        return this.failure('INVALID', `Unsupported action: ${actionValue}`);
    }
  }

  async close(): Promise<void> {
    await this.browserManager.close();
  }

  private async handleNavigateAction(input: Record<string, unknown>): Promise<BrowserActionResult> {
    const url = this.readTrimmedString(input.value);
    if (!url) {
      return this.failure('NAVIGATE', 'URL is required');
    }

    try {
      const page = await this.browserManager.getPage();
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      return this.success('NAVIGATE', { value: url });
    } catch {
      return this.failure('NAVIGATE', 'Could not navigate to the requested URL');
    }
  }

  private async handleScrollAction(input: Record<string, unknown>): Promise<BrowserActionResult> {
    const scrollValue = this.readScrollValue(input.value);
    if (scrollValue === null) {
      return this.failure('SCROLL', 'Scroll value must be a number');
    }

    try {
      const page = await this.browserManager.getPage();
      await page.evaluate((deltaY) => {
        window.scrollBy(0, deltaY);
      }, scrollValue);
      return this.success('SCROLL', { value: String(scrollValue) });
    } catch {
      return this.failure('SCROLL', 'Could not scroll the page');
    }
  }

  private async handleTargetedAction(
    action: 'CLICK' | 'TYPE' | 'SELECT',
    input: Record<string, unknown>,
    run: (locator: Locator, value: string) => Promise<void>,
  ): Promise<BrowserActionResult> {
    const target = this.readTrimmedString(input.target);
    if (!target) {
      return this.failure(action, 'Target is required');
    }

    if (action !== 'CLICK') {
      const value = this.readString(input.value);
      if (value === null) {
        return this.failure(action, 'Value is required');
      }

      return this.resolveAndRun(action, target, async (locator) => {
        await run(locator, value);
        return this.success(action, {
          target,
          value,
        });
      });
    }

    return this.resolveAndRun(action, target, async (locator) => {
      await run(locator, '');
      return this.success(action, {
        target,
      });
    });
  }

  private async resolveAndRun(
    action: BrowserActionKind,
    target: string,
    run: (locator: Locator, page: Page) => Promise<BrowserActionResult>,
  ): Promise<BrowserActionResult> {
    try {
      const page = await this.browserManager.getPage();
      const resolvedTarget = await this.targetResolver.resolve(page, target);
      if (!resolvedTarget) {
        return this.failure(action, 'Target element was not found', { target });
      }

      return await run(resolvedTarget.locator, page);
    } catch {
      return this.failure(action, 'Browser action failed', { target });
    }
  }

  private success(action: BrowserActionKind, extras: Partial<BrowserActionSuccess> = {}): BrowserActionSuccess {
    return {
      success: true,
      action,
      ...extras,
    };
  }

  private failure(action: BrowserActionKind | 'INVALID', error: string, extras: Partial<BrowserActionFailure> = {}): BrowserActionFailure {
    return {
      success: false,
      action,
      error,
      ...extras,
    };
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
