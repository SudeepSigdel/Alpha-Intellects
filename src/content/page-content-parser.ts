import type { PageContentSnapshot, ContentBlock } from '../contracts/page-content-schema';

interface PageContentExtractionOptions {
  attributeName?: string;
}

export function extractPageContentSnapshot(options: PageContentExtractionOptions = {}): PageContentSnapshot {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('extractPageContentSnapshot must run in a browser context');
  }

  const attributeName = options.attributeName ?? 'data-browser-content-id';

  type CandidateTag = 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'p' | 'li' | 'pre' | 'tr';

  const candidateTags = new Set<CandidateTag>(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'pre', 'tr']);

  const isElementNode = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE;
  const isTextNode = (node: Node): node is Text => node.nodeType === Node.TEXT_NODE;
  const lowerTagName = (value: unknown): string => (typeof value === 'string' ? value.toLowerCase() : '');
  const isCandidateTag = (tagName: string): tagName is CandidateTag => candidateTags.has(tagName as CandidateTag);

  const isExcludedTag = (tagName: string): boolean =>
    tagName === 'script'
    || tagName === 'style'
    || tagName === 'noscript'
    || tagName === 'template';

  const isHiddenElement = (element: Element): boolean => {
    const htmlElement = element as HTMLElement;
    if (htmlElement.hidden || htmlElement.getAttribute('aria-hidden') === 'true') {
      return true;
    }

    const view = htmlElement.ownerDocument?.defaultView;
    const style = view?.getComputedStyle?.(htmlElement);
    return Boolean(style && (style.display === 'none' || style.visibility === 'hidden'));
  };

  const isInExcludedAncestor = (element: Element): boolean => {
    let current: Element | null = element;
    while (current) {
      const tagName = lowerTagName(current.tagName);
      if (isExcludedTag(tagName) || isHiddenElement(current)) {
        return true;
      }

      if (tagName === 'nav' || current.getAttribute('role') === 'navigation') {
        return true;
      }

      current = current.parentElement;
    }

    return false;
  };

  const isEffectivelyVisible = (element: Element): boolean => {
    let current: Element | null = element;
    while (current) {
      if (isExcludedTag(lowerTagName(current.tagName))) {
        return false;
      }

      if (isHiddenElement(current)) {
        return false;
      }

      current = current.parentElement;
    }

    const htmlElement = element as HTMLElement;
    if (typeof htmlElement.getClientRects === 'function' && htmlElement.getClientRects().length === 0) {
      return false;
    }

    return true;
  };

  const normalizeWhitespace = (value: string): string => value.replace(/\s+/g, ' ').trim();

  const normalizeCodeText = (value: string): string => {
    const normalized = value.replace(/\r\n?/g, '\n');
    const lines = normalized.split('\n');

    while (lines.length > 0 && lines[0].trim().length === 0) {
      lines.shift();
    }

    while (lines.length > 0 && lines[lines.length - 1].trim().length === 0) {
      lines.pop();
    }

    const indents = lines
      .filter((line) => line.trim().length > 0)
      .map((line) => line.match(/^\s*/)?.[0].length ?? 0);
    const commonIndent = indents.length > 0 ? Math.min(...indents) : 0;

    return lines
      .map((line) => (commonIndent > 0 ? line.slice(commonIndent) : line))
      .join('\n')
      .trimEnd();
  };

  const collectText = (
    node: Node,
    options: {
      preserveLineBreaks?: boolean;
      skipNestedListItems?: boolean;
      isRoot?: boolean;
    } = {},
  ): string => {
    if (isTextNode(node)) {
      return node.nodeValue ?? '';
    }

    if (!isElementNode(node)) {
      return '';
    }

    const tagName = lowerTagName(node.tagName);
    if (isExcludedTag(tagName) || isHiddenElement(node)) {
      return '';
    }

    if (tagName === 'br') {
      return options.preserveLineBreaks ? '\n' : ' ';
    }

    if (options.skipNestedListItems && tagName === 'li' && options.isRoot !== true) {
      return '';
    }

    let text = '';
    for (const child of Array.from(node.childNodes)) {
      text += collectText(child, {
        preserveLineBreaks: options.preserveLineBreaks,
        skipNestedListItems: options.skipNestedListItems,
        isRoot: false,
      });
    }

    return text;
  };

  const getHeadingLevel = (tagName: string): number | undefined => {
    if (!/^h[1-6]$/.test(tagName)) {
      return undefined;
    }

    return Number(tagName.slice(1));
  };

  const collectTableRowText = (element: Element): string => {
    const cells = Array.from(element.children).filter((child): child is HTMLTableCellElement => {
      const tagName = lowerTagName(child.tagName);
      return tagName === 'td' || tagName === 'th';
    });

    if (cells.length === 0) {
      return normalizeWhitespace(collectText(element, { preserveLineBreaks: false }));
    }

    return cells
      .map((cell) => normalizeWhitespace(collectText(cell, { preserveLineBreaks: false })))
      .filter((part) => part.length > 0)
      .join(' | ');
  };

  const collectBlockText = (element: Element, type: ContentBlock['type']): string => {
    if (type === 'code') {
      return normalizeCodeText(collectText(element, { preserveLineBreaks: true }));
    }

    if (type === 'table-row') {
      return collectTableRowText(element);
    }

    return normalizeWhitespace(
      collectText(element, {
        preserveLineBreaks: false,
        skipNestedListItems: type === 'list-item',
        isRoot: true,
      }),
    );
  };

  const buildBlock = (element: Element, type: ContentBlock['type'], id: string): ContentBlock | null => {
    const text = collectBlockText(element, type);
    if (text.length === 0) {
      return null;
    }

    const block: ContentBlock = {
      id,
      type,
      text,
    };

    if (type === 'heading') {
      const level = getHeadingLevel(lowerTagName(element.tagName));
      if (level !== undefined) {
        block.level = level;
      }
    }

    return block;
  };

  const assignContentId = (element: Element, id: string): void => {
    element.setAttribute(attributeName, id);
  };

  const removeGeneratedContentIds = (root: ParentNode): void => {
    const walk = (node: Node): void => {
      if (!isElementNode(node)) {
        return;
      }

      node.removeAttribute(attributeName);
      for (const child of Array.from(node.childNodes)) {
        walk(child);
      }
    };

    if (isElementNode(root as unknown as Node)) {
      walk(root as unknown as Node);
      return;
    }

    for (const child of Array.from(root.childNodes)) {
      walk(child);
    }
  };

  const traverseForContent = (
    node: Node,
    state: {
      blocks: ContentBlock[];
      nextId: () => string;
      nearestCandidateTag: CandidateTag | null;
    },
  ): void => {
    if (!isElementNode(node)) {
      return;
    }

    const element = node as HTMLElement;
    const tagName = lowerTagName(element.tagName);

    if (isInExcludedAncestor(element) || !isEffectivelyVisible(element)) {
      return;
    }

    const isCandidate = isCandidateTag(tagName);
    const isNestedListItem = tagName === 'li' && state.nearestCandidateTag === 'li';

    if (isCandidate && state.nearestCandidateTag !== null && !isNestedListItem) {
      return;
    }

    if (isCandidate) {
      const blockType: ContentBlock['type'] = /^h[1-6]$/.test(tagName)
        ? 'heading'
        : tagName === 'p'
          ? 'paragraph'
          : tagName === 'li'
            ? 'list-item'
            : tagName === 'pre'
              ? 'code'
              : 'table-row';

      const id = state.nextId();
      const block = buildBlock(element, blockType, id);
      if (block) {
        assignContentId(element, id);
        state.blocks.push(block);
      }

      if (tagName !== 'li') {
        return;
      }
    }

    const nextNearestCandidateTag = isCandidate ? tagName as CandidateTag : state.nearestCandidateTag;
    for (const child of Array.from(element.childNodes)) {
      traverseForContent(child, {
        blocks: state.blocks,
        nextId: state.nextId,
        nearestCandidateTag: nextNearestCandidateTag,
      });
    }
  };

  const root = document.body ?? document.documentElement;
  const snapshotWindow = window as Window & { __aegisContentSnapshotCounter__?: number };

  if (!root) {
    snapshotWindow.__aegisContentSnapshotCounter__ =
      (snapshotWindow.__aegisContentSnapshotCounter__ ?? 0) + 1;
    return {
      snapshotId: `s${snapshotWindow.__aegisContentSnapshotCounter__}`,
      url: window.location.href,
      title: document.title,
      blocks: [],
    };
  }

  removeGeneratedContentIds(root);

  const blocks: ContentBlock[] = [];
  let blockCount = 0;
  const nextId = (): string => {
    blockCount += 1;
    return `c${blockCount}`;
  };

  traverseForContent(root, {
    blocks,
    nextId,
    nearestCandidateTag: null,
  });

  snapshotWindow.__aegisContentSnapshotCounter__ =
    (snapshotWindow.__aegisContentSnapshotCounter__ ?? 0) + 1;

  return {
    snapshotId: `s${snapshotWindow.__aegisContentSnapshotCounter__}`,
    url: window.location.href,
    title: document.title,
    blocks,
  };
}
