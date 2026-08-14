import type { Page } from 'playwright';

import {
  INTERACTIVE_DOM_ID_ATTRIBUTE,
  type InteractiveDOMElementDescriptor,
  type InteractiveDOMSnapshot,
} from './types';

const SUPPORTED_INTERACTIVE_SELECTOR = 'input, button, select, textarea, a[href]';

export interface InteractiveDOMExtractorOptions {
  attributeName?: string;
}

export class InteractiveDOMExtractor {
  private readonly attributeName: string;

  constructor(options: InteractiveDOMExtractorOptions = {}) {
    this.attributeName = options.attributeName ?? INTERACTIVE_DOM_ID_ATTRIBUTE;
  }

  async extract(page: Page): Promise<InteractiveDOMSnapshot> {
    const elements = await page.evaluate(
      ({ attributeName, selector }) => {
        const isVisible = (element: Element): boolean => {
          if (!(element instanceof HTMLElement)) {
            return false;
          }

          const style = window.getComputedStyle(element);
          if (style.display === 'none' || style.visibility === 'hidden') {
            return false;
          }

          return element.getClientRects().length > 0;
        };

        document.querySelectorAll(`[${attributeName}]`).forEach((element) => {
          element.removeAttribute(attributeName);
        });

        const supportedElements = Array.from(document.querySelectorAll(selector)).filter((element): element is HTMLElement => {
          if (!(element instanceof HTMLElement)) {
            return false;
          }

          if (!isVisible(element)) {
            return false;
          }

          if (element.tagName === 'INPUT' && element instanceof HTMLInputElement && element.type === 'hidden') {
            return false;
          }

          return true;
        });

        return supportedElements.map((element, index) => {
          const id = `e${index + 1}`;
          element.setAttribute(attributeName, id);

          return {
            id,
            tag: element.tagName.toLowerCase(),
          };
        });
      },
      {
        attributeName: this.attributeName,
        selector: SUPPORTED_INTERACTIVE_SELECTOR,
      },
    );

    return {
      elements: elements as InteractiveDOMElementDescriptor[],
    };
  }

  get attribute(): string {
    return this.attributeName;
  }
}

export type { InteractiveDOMElementDescriptor, InteractiveDOMSnapshot, InteractiveDOMTag } from './types';
