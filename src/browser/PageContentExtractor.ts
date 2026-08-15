import type { Page } from 'playwright';

import type { PageContentSnapshot } from '../contracts/page-content-schema';
import { CONTENT_ID_ATTRIBUTE } from '../content/content-constants';
import { extractPageContentSnapshot } from '../content/page-content-parser';

export interface PageContentExtractorOptions {
  attributeName?: string;
}

export class PageContentExtractor {
  private readonly attributeName: string;

  constructor(options: PageContentExtractorOptions = {}) {
    this.attributeName = options.attributeName ?? CONTENT_ID_ATTRIBUTE;
  }

  async extract(page: Page): Promise<PageContentSnapshot> {
    return page.evaluate(extractPageContentSnapshot, {
      attributeName: this.attributeName,
    });
  }
}

