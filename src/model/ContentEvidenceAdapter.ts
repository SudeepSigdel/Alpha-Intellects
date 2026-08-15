import type { PageContentSnapshot, ContentBlock } from '../contracts/page-content-schema';
import type { ContentEvidence } from '../content/content-evidence-selector';

function formatString(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '""';
  }

  if (/[\s"\\]/.test(trimmed)) {
    return JSON.stringify(trimmed);
  }

  return trimmed;
}

function formatBlock(block: ContentBlock): string[] {
  const header = [`[${block.id}] ${block.type.toUpperCase()}`];
  if (block.type === 'heading' && typeof block.level === 'number') {
    header[0] += ` level=${block.level}`;
  }

  return [...header, block.text];
}

function buildBlockIndex(snapshot: PageContentSnapshot): Map<string, { block: ContentBlock; index: number }> {
  const map = new Map<string, { block: ContentBlock; index: number }>();
  snapshot.blocks.forEach((block, index) => {
    map.set(block.id, { block, index });
  });
  return map;
}

function resolveHeadingText(
  snapshot: PageContentSnapshot,
  blockIndex: Map<string, { block: ContentBlock; index: number }>,
  blockIds: readonly string[],
): string | undefined {
  for (const blockId of blockIds) {
    const entry = blockIndex.get(blockId);
    if (entry?.block.type === 'heading') {
      return entry.block.text;
    }
  }

  const firstBlockId = blockIds[0];
  const firstEntry = firstBlockId ? blockIndex.get(firstBlockId) : undefined;
  if (!firstEntry) {
    return undefined;
  }

  for (let index = firstEntry.index - 1; index >= 0; index -= 1) {
    const candidate = snapshot.blocks[index];
    if (candidate.type === 'heading') {
      return candidate.text;
    }
  }

  return undefined;
}

function findBlockOrThrow(
  snapshot: PageContentSnapshot,
  blockIndex: Map<string, { block: ContentBlock; index: number }>,
  blockId: string,
): ContentBlock {
  const entry = blockIndex.get(blockId);
  if (!entry) {
    throw new Error(`Evidence block ${blockId} was not found in the current snapshot.`);
  }

  return entry.block;
}

export function contentEvidenceToContext(
  query: string,
  snapshot: PageContentSnapshot,
  evidence: readonly ContentEvidence[],
): string {
  const blockIndex = buildBlockIndex(snapshot);
  const normalizedQuery = query.trim();
  const lines = [
    'PAGE',
    `title: ${formatString(snapshot.title)}`,
    `url: ${formatString(snapshot.url)}`,
    '',
    'QUERY',
    JSON.stringify(normalizedQuery),
    '',
    'EVIDENCE',
  ];

  if (evidence.length === 0) {
    lines.push('(none)');
    return lines.join('\n');
  }

  for (const item of evidence) {
    const heading = resolveHeadingText(snapshot, blockIndex, item.blockIds);
    lines.push(`[${item.chunkId}]`);
    lines.push(`heading: ${heading !== undefined ? formatString(heading) : '(none)'}`);
    lines.push(`blocks: ${item.blockIds.join(',') || '(none)'}`);
    lines.push(`matchedTerms: ${item.matchedTerms.length > 0 ? item.matchedTerms.join(', ') : '(none)'}`);

    for (const blockId of item.blockIds) {
      const block = findBlockOrThrow(snapshot, blockIndex, blockId);
      lines.push('');
      lines.push(...formatBlock(block));
    }

    lines.push('');
  }

  if (lines[lines.length - 1] === '') {
    lines.pop();
  }

  return lines.join('\n');
}
