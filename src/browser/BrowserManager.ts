import { chromium, type Browser, type BrowserContext, type LaunchOptions, type Page } from 'playwright';

import type { BrowserManagerOptions } from './types';

export class BrowserManager {
  private readonly headless: boolean;
  private readonly reusePage: boolean;
  private readonly viewport: { width: number; height: number };

  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  constructor(options: BrowserManagerOptions = {}) {
    this.headless = options.headless ?? true;
    this.reusePage = options.reusePage ?? true;
    this.viewport = options.viewport ?? { width: 1280, height: 900 };
  }

  isLaunched(): boolean {
    return this.browser !== null;
  }

  async launch(): Promise<void> {
    if (this.browser) {
      return;
    }

    const launchOptions: LaunchOptions = {
      headless: this.headless,
    };

    this.browser = await chromium.launch(launchOptions);
    this.context = await this.browser.newContext({
      viewport: this.viewport,
    });

    if (this.reusePage) {
      this.page = await this.context.newPage();
    }
  }

  async getPage(): Promise<Page> {
    this.assertReady();

    if (this.page) {
      return this.page;
    }

    if (!this.context) {
      throw new Error('Browser context is not available');
    }

    this.page = await this.context.newPage();
    return this.page;
  }

  async newPage(): Promise<Page> {
    this.assertReady();

    if (!this.context) {
      throw new Error('Browser context is not available');
    }

    const page = await this.context.newPage();
    if (this.reusePage) {
      this.page = page;
    }

    return page;
  }

  async close(): Promise<void> {
    const page = this.page;
    const context = this.context;
    const browser = this.browser;

    this.page = null;
    this.context = null;
    this.browser = null;

    if (page) {
      await page.close().catch(() => undefined);
    }

    if (context) {
      await context.close().catch(() => undefined);
    }

    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }

  private assertReady(): void {
    if (!this.browser || !this.context) {
      throw new Error('Browser has not been launched');
    }
  }
}
