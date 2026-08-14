import type { Page } from 'playwright';

import type { DOMElement, DOMOption, DOMSnapshot } from '../contracts/dom-schema';
import {
  INTERACTIVE_DOM_ID_ATTRIBUTE,
} from './types';

const SUPPORTED_INTERACTIVE_SELECTOR = 'input, button, select, textarea, a[href]';

export interface InteractiveDOMExtractorOptions {
  attributeName?: string;
}

export class InteractiveDOMExtractor {
  private readonly attributeName: string;
  private snapshotCounter = 0;

  constructor(options: InteractiveDOMExtractorOptions = {}) {
    this.attributeName = options.attributeName ?? INTERACTIVE_DOM_ID_ATTRIBUTE;
  }

  async extract(page: Page): Promise<DOMSnapshot> {
    const snapshotId = this.nextSnapshotId();
    const [title, elements] = await Promise.all([
      page.title(),
      page.evaluate(
        ({ attributeName, selector }) => {
          const normalizeText = (value: string | null | undefined): string | undefined => {
            const trimmed = value?.trim();
            return trimmed && trimmed.length > 0 ? trimmed : undefined;
          };

          const isVisible = (element: Element): boolean => {
            if (!(element instanceof HTMLElement)) {
              return false;
            }

            if (element.hidden || element.getAttribute('aria-hidden') === 'true') {
              return false;
            }

            const style = window.getComputedStyle(element);
            if (style.display === 'none' || style.visibility === 'hidden') {
              return false;
            }

            return element.getClientRects().length > 0;
          };

          const getVisibleText = (element: Element): string | undefined => {
            if (!(element instanceof HTMLElement)) {
              return undefined;
            }

            const text = normalizeText(element.innerText) ?? normalizeText(element.textContent);
            return text;
          };

          const getRole = (element: HTMLElement): string | undefined => {
            const explicitRole = normalizeText(element.getAttribute('role'));
            if (explicitRole) {
              return explicitRole;
            }

            if (element instanceof HTMLButtonElement) {
              return 'button';
            }

            if (element instanceof HTMLTextAreaElement) {
              return 'textbox';
            }

            if (element instanceof HTMLSelectElement) {
              return 'combobox';
            }

            if (element instanceof HTMLAnchorElement) {
              return 'link';
            }

            if (element instanceof HTMLInputElement) {
              switch (element.type) {
                case 'checkbox':
                  return 'checkbox';
                case 'radio':
                  return 'radio';
                case 'button':
                case 'submit':
                case 'reset':
                case 'image':
                case 'file':
                  return 'button';
                default:
                  return 'textbox';
              }
            }

            return undefined;
          };

          const getLabel = (element: HTMLElement): string | undefined => {
            const labels = 'labels' in element
              ? Array.from((element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement).labels ?? [])
              : [];
            for (const label of labels) {
              const text = getVisibleText(label);
              if (text) {
                return text;
              }
            }

            const wrappingLabel = element.closest('label');
            if (wrappingLabel) {
              const text = getVisibleText(wrappingLabel);
              if (text) {
                return text;
              }
            }

            const labelledBy = normalizeText(element.getAttribute('aria-labelledby'));
            if (labelledBy) {
              const parts = labelledBy
                .split(/\s+/)
                .map((id) => document.getElementById(id))
                .map((labelElement) => (labelElement ? getVisibleText(labelElement) : undefined))
                .filter((value): value is string => Boolean(value));

              if (parts.length > 0) {
                return parts.join(' ');
              }
            }

            return undefined;
          };

          const getAriaLabel = (element: HTMLElement): string | undefined => normalizeText(element.getAttribute('aria-label'));

          const getCommonFields = (element: HTMLElement): Partial<DOMElement> => {
            const fields: Partial<DOMElement> = {};
            const role = getRole(element);
            if (role) {
              fields.role = role;
            }

            const label = getLabel(element);
            if (label) {
              fields.label = label;
            }

            const ariaLabel = getAriaLabel(element);
            if (ariaLabel) {
              fields.ariaLabel = ariaLabel;
            }

            const name = normalizeText(element.getAttribute('name'));
            if (name) {
              fields.name = name;
            }

            const placeholder = normalizeText(element.getAttribute('placeholder'));
            if (placeholder && (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
              fields.placeholder = placeholder;
            }

            if (element instanceof HTMLButtonElement || element instanceof HTMLAnchorElement) {
              const text = getVisibleText(element);
              if (text) {
                fields.text = text;
              }
            }

            const disabled = element instanceof HTMLInputElement
              || element instanceof HTMLButtonElement
              || element instanceof HTMLSelectElement
              || element instanceof HTMLTextAreaElement
              ? element.disabled
              : undefined;

            if (disabled !== undefined) {
              fields.disabled = disabled;
            }

            const selected = element instanceof HTMLSelectElement
              ? Array.from(element.options).some((option) => option.selected)
              : undefined;

            if (selected !== undefined) {
              fields.selected = selected;
            }

            return fields;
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

            const snapshotElement: DOMElement = {
              id,
              tag: element.tagName.toLowerCase(),
              ...getCommonFields(element),
            };

            if (element instanceof HTMLInputElement) {
              const inputType = normalizeText(element.type);
              if (inputType) {
                snapshotElement.type = inputType;
              }

              if (element.type === 'checkbox' || element.type === 'radio') {
                snapshotElement.checked = element.checked;
              }
            }

            if (element instanceof HTMLSelectElement) {
              snapshotElement.options = Array.from(element.options).map((option): DOMOption => ({
                value: option.value,
                text: normalizeText(option.text) ?? '',
                selected: option.selected || undefined,
              }));
            }

            return snapshotElement;
          });
        },
        {
          attributeName: this.attributeName,
          selector: SUPPORTED_INTERACTIVE_SELECTOR,
        },
      ),
    ]);

    return {
      snapshotId,
      url: page.url(),
      title,
      elements: elements as DOMElement[],
    };
  }

  get attribute(): string {
    return this.attributeName;
  }

  private nextSnapshotId(): string {
    this.snapshotCounter += 1;
    return `s${this.snapshotCounter}`;
  }
}

export type { InteractiveDOMElementDescriptor, InteractiveDOMSnapshot, InteractiveDOMTag } from './types';
