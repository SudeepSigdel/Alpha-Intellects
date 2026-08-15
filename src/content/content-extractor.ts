import type { ContentBlock, ContentSnapshot } from '../contracts/content-schema';

interface ContentExtractorWindow extends Window {
  __aegisContentSnapshotCounter?: number;
}

export function extractContentSnapshot(): ContentSnapshot {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('extractContentSnapshot must run in a browser context');
  }

  const BLOCK_LIMIT = 512;

  const EXCLUDED_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'IFRAME',
    'CANVAS',
    'SVG',
    'TEMPLATE',
    'FORM',
    'NAV',
    'HEADER',
    'FOOTER',
    'ASIDE',
  ]);

  const EXCLUDED_ROLES = new Set([
    'navigation',
    'banner',
    'contentinfo',
    'complementary',
    'dialog',
    'toolbar',
    'menu',
    'menubar',
    'tablist',
    'search',
    'alert',
    'status',
    'log',
    'timer',
    'button',
    'textbox',
    'combobox',
    'listbox',
    'checkbox',
    'radio',
    'switch',
    'tab',
    'progressbar',
    'slider',
    'scrollbar',
  ]);

  const BOILERPLATE_PATTERN =
    /cookie|consent|advert|ads-|\bad[-_]|google-ads|sponsor|promo|tracking|analytics|social|share|newsletter|subscribe|sidebar|breadcrumb|pagination|comment|footer|header|nav|menu|modal|popup|overlay|toast|notification|chrome|extension/i;

  const CONTENT_ROLE_PATTERN = /^(article|main|region|contentinfo|banner|navigation|complementary)$/;

  const snapshotWindow = window as ContentExtractorWindow;

  const normalizeText = (value: string | null | undefined): string | undefined => {
    const collapsed = value?.replace(/\s+/g, ' ').trim();
    return collapsed && collapsed.length > 0 ? collapsed : undefined;
  };

  const getText = (element: Element): string | undefined => {
    if (!(element instanceof HTMLElement)) {
      return undefined;
    }

    return normalizeText(element.innerText) ?? normalizeText(element.textContent);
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

  const isBoilerplate = (element: Element): boolean => {
    const identifier = [
      element.id,
      element.getAttribute('class'),
      element.getAttribute('title'),
      element.getAttribute('aria-label'),
    ]
      .filter((value): value is string => Boolean(value))
      .join(' ');

    return BOILERPLATE_PATTERN.test(identifier);
  };

  const getRole = (element: Element): string | null => {
    const explicit = element.getAttribute('role');
    if (explicit) return explicit;
    const role = element.getAttribute('data-role');
    return role ?? null;
  };

  const isContentRegion = (element: Element): boolean => {
    const role = getRole(element);
    if (role && CONTENT_ROLE_PATTERN.test(role)) {
      return true;
    }
    return element.matches('main, article, section[aria-label], section[aria-labelledby]');
  };

  const headingLevel = (tagName: string): number | undefined => {
    const level = Number(tagName[1]);
    return level >= 1 && level <= 6 ? level : undefined;
  };

  const description =
    normalizeText(document.querySelector('meta[name="description"]')?.getAttribute('content')) ??
    normalizeText(document.querySelector('meta[property="og:description"]')?.getAttribute('content'));

  const blocks: ContentBlock[] = [];
  const seenTexts = new Set<string>();
  let idCounter = 0;

  const emit = (block: Omit<ContentBlock, 'id'>): void => {
    if (blocks.length >= BLOCK_LIMIT) {
      return;
    }

    const signature = normalizeText([block.text, ...(block.items ?? [])].filter(Boolean).join(' '));
    if (!signature) {
      return;
    }

    if (seenTexts.has(signature)) {
      return;
    }

    seenTexts.add(signature);
    idCounter += 1;
    blocks.push({ id: `b${idCounter}`, ...block });
  };

  const emitLink = (element: HTMLAnchorElement): void => {
    if (!isVisible(element)) {
      return;
    }

    const text = getText(element);
    if (!text) {
      return;
    }

    emit({
      type: 'paragraph',
      text: `[${text}](${element.href})`,
    });
  };

  const walk = (root: Element): void => {
    for (const element of Array.from(root.children)) {
      if (blocks.length >= BLOCK_LIMIT) {
        return;
      }

      if (!isVisible(element)) {
        continue;
      }

      if (element instanceof HTMLAnchorElement && element.href) {
        emitLink(element);
        continue;
      }

      const role = getRole(element);
      if (role && EXCLUDED_ROLES.has(role)) {
        continue;
      }

      if (element instanceof HTMLElement && isBoilerplate(element)) {
        continue;
      }

      if (element instanceof HTMLHeadingElement) {
        const level = headingLevel(element.tagName);
        const text = getText(element);
        if (level !== undefined && text) {
          emit({ type: 'heading', text, level });
        }
        continue;
      }

      if (element instanceof HTMLParagraphElement) {
        const text = getText(element);
        if (text) {
          emit({ type: 'paragraph', text });
        }
        continue;
      }

      if (element instanceof HTMLUListElement || element instanceof HTMLOListElement) {
        const items = Array.from(element.querySelectorAll(':scope > li'))
          .map((item) => getText(item))
          .filter((item): item is string => Boolean(item));
        if (items.length > 0) {
          emit({ type: 'list', items });
        }
        continue;
      }

      if (element instanceof HTMLTableElement) {
        const rows = Array.from(element.querySelectorAll('tr'))
          .map((row) =>
            Array.from(row.querySelectorAll('th, td'))
              .map((cell) => getText(cell))
              .filter((cell): cell is string => Boolean(cell))
              .join(' | '),
          )
          .filter((row) => row.length > 0);
        if (rows.length > 0) {
          emit({ type: 'table', items: rows });
        }
        continue;
      }

      if (element instanceof HTMLQuoteElement) {
        const text = getText(element);
        if (text) {
          emit({ type: 'quote', text });
        }
        continue;
      }

      if (EXCLUDED_TAGS.has(element.tagName) && !isContentRegion(element)) {
        continue;
      }

      if (isContentRegion(element)) {
        const childCount = Array.from(element.children).length;
        if (childCount === 0) {
          const text = getText(element);
          if (text) {
            emit({ type: 'section', text });
          }
          continue;
        }
        walk(element);
        continue;
      }

      if (element instanceof HTMLElement && getText(element)) {
        emit({ type: 'paragraph', text: getText(element)! });
      }

      walk(element);
    }
  };

  if (document.body) {
    walk(document.body);
  }

  snapshotWindow.__aegisContentSnapshotCounter =
    (snapshotWindow.__aegisContentSnapshotCounter ?? 0) + 1;

  return {
    snapshotId: `s${snapshotWindow.__aegisContentSnapshotCounter}`,
    url: window.location.href,
    title: document.title,
    description,
    blocks,
  };
}
