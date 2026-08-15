import type { ContentFilterResult } from './content-filter';
import type { ContentBlock } from '../contracts/content-schema';

/**
 * Renders a filtered content result to deterministic, serializable display
 * text. No model output is involved: the text is derived purely from the
 * captured snapshot blocks, so the same result always renders the same text.
 */
export function renderContentFilterResult(result: ContentFilterResult): string {
  const lines: string[] = [];

  if (result.blocks.length === 0) {
    return '(No matching content was found on this page.)';
  }

  for (const block of result.blocks) {
    lines.push(...renderBlock(block));
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function renderBlock(block: ContentBlock): string[] {
  switch (block.type) {
    case 'heading': {
      const level = block.level ?? 2;
      return [`${'#'.repeat(Math.min(level, 6))} ${block.text ?? ''}`];
    }
    case 'paragraph':
      return [block.text ?? ''];
    case 'list':
      return (block.items ?? []).map((item) => `- ${item}`);
    case 'table':
      return (block.items ?? []).map((row) => `| ${row} |`);
    case 'quote':
      return [`> ${block.text ?? ''}`];
    case 'section':
      return [block.text ?? ''];
    default:
      return [block.text ?? ''];
  }
}
