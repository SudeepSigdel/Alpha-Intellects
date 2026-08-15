import type { PageContentSnapshot, ContentBlock } from '../contracts/page-content-schema';
import type { ModelRequest } from './types';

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

  const lines = [...header, block.text];
  return lines;
}

export function pageContentToContext(snapshot: PageContentSnapshot): string {
  const lines = [
    'PAGE',
    `title: ${formatString(snapshot.title)}`,
    `url: ${formatString(snapshot.url)}`,
    '',
    'CONTENT',
  ];

  if (snapshot.blocks.length === 0) {
    lines.push('(none)');
    return lines.join('\n');
  }

  for (const block of snapshot.blocks) {
    lines.push(...formatBlock(block));
    lines.push('');
  }

  if (lines[lines.length - 1] === '') {
    lines.pop();
  }

  return lines.join('\n');
}

export function buildContentModelRequest(task: string, snapshot: PageContentSnapshot): ModelRequest {
  return {
    task,
    context: pageContentToContext(snapshot),
  };
}
