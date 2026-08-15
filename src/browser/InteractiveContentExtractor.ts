import type { Page } from 'playwright';

import type { ContentSnapshot } from '../contracts/content-schema';
import { extractContentSnapshot } from '../content/content-extractor';

export class InteractiveContentExtractor {
  async extract(page: Page): Promise<ContentSnapshot> {
    return page.evaluate(extractContentSnapshot);
  }
}