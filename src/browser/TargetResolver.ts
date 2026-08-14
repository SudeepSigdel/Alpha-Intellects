import type { Page } from 'playwright';

import { INTERACTIVE_DOM_ID_ATTRIBUTE } from './types';
import type { ResolvedTarget } from './types';

export interface TargetResolver {
  resolve(page: Page, target: string): Promise<ResolvedTarget | null>;
}

export interface AttributeTargetResolverOptions {
  attributeName?: string;
  aliases?: Record<string, string>;
}

function escapeAttributeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export class AttributeTargetResolver implements TargetResolver {
  private readonly attributeName: string;
  private readonly aliases: Record<string, string>;

  constructor(options: AttributeTargetResolverOptions = {}) {
    this.attributeName = options.attributeName ?? 'data-browser-target';
    this.aliases = options.aliases ?? {};
  }

  async resolve(page: Page, target: string): Promise<ResolvedTarget | null> {
    const actualTarget = this.aliases[target] ?? target;
    const selector = `[${this.attributeName}="${escapeAttributeValue(actualTarget)}"]`;
    const locator = page.locator(selector).first();

    if ((await locator.count()) === 0) {
      return null;
    }

    return {
      target: actualTarget,
      locator,
    };
  }
}

export class InteractiveDOMTargetResolver extends AttributeTargetResolver {
  constructor(options: Omit<AttributeTargetResolverOptions, 'attributeName'> = {}) {
    super({
      ...options,
      attributeName: INTERACTIVE_DOM_ID_ATTRIBUTE,
    });
  }
}
