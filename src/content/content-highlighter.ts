import { CONTENT_ID_ATTRIBUTE } from './content-constants';
import { resolveContentBlock } from './content-target-resolver';

export interface ContentHighlightResult {
  snapshotId: string;
  orderedBlockIds: readonly string[];
  highlightedBlockIds: readonly string[];
  missingBlockIds: readonly string[];
  scrolledBlockId?: string;
}

export interface HighlightContentBlocksOptions {
  attributeName?: string;
  highlightDurationMs?: number;
}

interface StyledElementSnapshot {
  element: HTMLElement;
  outline: string;
  outlineOffset: string;
  backgroundColor: string;
  boxShadow: string;
  transition: string;
}

function normalizeBlockIds(blockIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const blockId of blockIds) {
    if (seen.has(blockId)) {
      continue;
    }

    seen.add(blockId);
    normalized.push(blockId);
  }

  return normalized;
}

function getSetTimeout(): typeof setTimeout {
  if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
    return window.setTimeout.bind(window);
  }

  return setTimeout;
}

export function highlightContentBlocks(
  blockIds: readonly string[],
  snapshotId: string,
  options: HighlightContentBlocksOptions = {},
): ContentHighlightResult {
  if (typeof document === 'undefined') {
    throw new Error('highlightContentBlocks must run in a browser context');
  }

  const attributeName = options.attributeName ?? CONTENT_ID_ATTRIBUTE;
  const highlightDurationMs = options.highlightDurationMs ?? 2_000;
  const normalizedBlockIds = normalizeBlockIds(blockIds);
  const resolved: Array<{ blockId: string; element: HTMLElement }> = [];
  const missingBlockIds: string[] = [];

  for (const blockId of normalizedBlockIds) {
    const element = resolveContentBlock(blockId, { attributeName });
    if (!element) {
      missingBlockIds.push(blockId);
      continue;
    }

    resolved.push({ blockId, element });
  }

  const firstResolved = resolved[0];
  if (firstResolved) {
    firstResolved.element.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  const styleSnapshots: StyledElementSnapshot[] = resolved.map(({ element }) => ({
    element,
    outline: element.style.outline,
    outlineOffset: element.style.outlineOffset,
    backgroundColor: element.style.backgroundColor,
    boxShadow: element.style.boxShadow,
    transition: element.style.transition,
  }));

  for (const { element } of resolved) {
    element.style.transition = 'outline-color 120ms ease, background-color 120ms ease, box-shadow 120ms ease';
    element.style.outline = '2px solid rgba(245, 158, 11, 0.95)';
    element.style.outlineOffset = '2px';
    element.style.backgroundColor = 'rgba(245, 158, 11, 0.16)';
    element.style.boxShadow = '0 0 0 3px rgba(245, 158, 11, 0.18)';
  }

  if (styleSnapshots.length > 0) {
    const timeout = getSetTimeout();
    timeout(() => {
      for (const snapshot of styleSnapshots) {
        snapshot.element.style.outline = snapshot.outline;
        snapshot.element.style.outlineOffset = snapshot.outlineOffset;
        snapshot.element.style.backgroundColor = snapshot.backgroundColor;
        snapshot.element.style.boxShadow = snapshot.boxShadow;
        snapshot.element.style.transition = snapshot.transition;
      }
    }, highlightDurationMs);
  }

  return {
    snapshotId,
    orderedBlockIds: normalizedBlockIds,
    highlightedBlockIds: resolved.map(({ blockId }) => blockId),
    missingBlockIds,
    scrolledBlockId: firstResolved?.blockId,
  };
}
