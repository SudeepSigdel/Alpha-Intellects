import type { PageContentSnapshot, ContentBlock } from '../contracts/page-content-schema';

export interface ContentChunk {
  id: string;
  blockIds: readonly string[];
  text: string;
  heading?: string;
  headingBlockId?: string;
}

export interface ContentChunker {
  chunk(snapshot: PageContentSnapshot): readonly ContentChunk[];
}

interface MutableChunk {
  id: string;
  blockIds: string[];
  textParts: string[];
  heading?: string;
  headingBlockId?: string;
}

interface SectionContext {
  heading?: string;
  headingBlockId?: string;
}

const DEFAULT_MAX_BLOCKS_PER_CHUNK = 6;
const DEFAULT_MAX_CHARACTERS_PER_CHUNK = 1_600;

function isHeadingBlock(block: ContentBlock): boolean {
  return block.type === 'heading';
}

function createChunkId(index: number): string {
  return `chunk-${index}`;
}

function buildChunkText(textParts: readonly string[]): string {
  return textParts.join('\n\n').trim();
}

function finalizeChunk(chunks: MutableChunk[], chunk: MutableChunk | null): MutableChunk | null {
  if (!chunk) {
    return null;
  }

  if (chunk.blockIds.length === 0) {
    return null;
  }

  chunks.push(chunk);
  return null;
}

function startChunk(
  nextId: number,
  context: SectionContext,
  isHeadingBlockInChunk: boolean,
  block?: ContentBlock,
): MutableChunk {
  const blockIds: string[] = [];
  const textParts: string[] = [];

  if (block) {
    blockIds.push(block.id);
    textParts.push(block.text);
  }

  return {
    id: createChunkId(nextId),
    blockIds,
    textParts,
    ...(context.heading !== undefined ? { heading: context.heading } : {}),
    ...(isHeadingBlockInChunk && context.headingBlockId ? { headingBlockId: context.headingBlockId } : {}),
  };
}

function currentChunkLength(chunk: MutableChunk): number {
  return buildChunkText(chunk.textParts).length;
}

export class DeterministicContentChunker implements ContentChunker {
  constructor(
    private readonly maxBlocksPerChunk = DEFAULT_MAX_BLOCKS_PER_CHUNK,
    private readonly maxCharactersPerChunk = DEFAULT_MAX_CHARACTERS_PER_CHUNK,
  ) {}

  chunk(snapshot: PageContentSnapshot): readonly ContentChunk[] {
    const chunks: MutableChunk[] = [];
    let currentChunk: MutableChunk | null = null;
    let nextChunkIndex = 1;
    let currentSection: SectionContext = {};

    const flushCurrent = (): void => {
      currentChunk = finalizeChunk(chunks, currentChunk);
    };

    for (const block of snapshot.blocks) {
      if (isHeadingBlock(block)) {
        flushCurrent();
        currentSection = {
          heading: block.text,
          headingBlockId: block.id,
        };
        currentChunk = startChunk(nextChunkIndex, currentSection, true, block);
        nextChunkIndex += 1;
        continue;
      }

      const wouldExceedBlockLimit = currentChunk !== null
        && currentChunk.blockIds.length >= this.maxBlocksPerChunk;
      const wouldExceedCharacterLimit = currentChunk !== null
        && currentChunk.textParts.length > 0
        && currentChunkLength(currentChunk) + block.text.length + 2 > this.maxCharactersPerChunk;

      if (currentChunk && (wouldExceedBlockLimit || wouldExceedCharacterLimit)) {
        flushCurrent();
        currentChunk = null;
      }

      if (!currentChunk) {
        currentChunk = startChunk(nextChunkIndex, currentSection, false);
        nextChunkIndex += 1;
      }

      currentChunk.blockIds.push(block.id);
      currentChunk.textParts.push(block.text);
    }

    flushCurrent();

    return chunks.map((chunk) => ({
      id: chunk.id,
      blockIds: chunk.blockIds,
      text: buildChunkText(chunk.textParts),
      ...(chunk.heading !== undefined ? { heading: chunk.heading } : {}),
      ...(chunk.headingBlockId !== undefined ? { headingBlockId: chunk.headingBlockId } : {}),
    }));
  }
}

export const defaultContentChunker = new DeterministicContentChunker();
