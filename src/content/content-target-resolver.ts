import { CONTENT_ID_ATTRIBUTE } from './content-constants';

export interface ResolveContentBlockOptions {
  attributeName?: string;
}

function escapeAttributeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function resolveContentBlock(blockId: string, options: ResolveContentBlockOptions = {}): HTMLElement | null {
  if (typeof document === 'undefined') {
    throw new Error('resolveContentBlock must run in a browser context');
  }

  const attributeName = options.attributeName ?? CONTENT_ID_ATTRIBUTE;
  const selector = `[${attributeName}="${escapeAttributeValue(blockId)}"]`;
  const element = document.querySelector(selector);

  return element instanceof HTMLElement ? element : null;
}
