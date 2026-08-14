import type { Page } from 'playwright';

import type { DOMSnapshot } from '../contracts/dom-schema';
import { extractDOMSnapshot } from '../content/dom-parser';
import { INTERACTIVE_DOM_ID_ATTRIBUTE } from './types';

export interface InteractiveDOMExtractorOptions {
  attributeName?: string;
}

export class InteractiveDOMExtractor {
  private readonly attributeName: string;

  constructor(options: InteractiveDOMExtractorOptions = {}) {
    this.attributeName = options.attributeName ?? INTERACTIVE_DOM_ID_ATTRIBUTE;
  }

  async extract(page: Page): Promise<DOMSnapshot> {
    return page.evaluate(extractDOMSnapshot, {
      attributeName: this.attributeName,
    });
  }

  get attribute(): string {
    return this.attributeName;
  }
}

export type { InteractiveDOMElementDescriptor, InteractiveDOMSnapshot, InteractiveDOMTag } from './types';
