import { normalizeRetrievalText } from './content-normalizer';
import type { RetrievedContentChunk } from './content-retriever';

export interface ContentEvidence {
  chunkId: string;
  blockIds: readonly string[];
  text: string;
  score: number;
  matchedTerms: readonly string[];
}

export interface ContentEvidenceSelectionOptions {
  maxChunks?: number;
  maxCharacters?: number;
}

export interface ContentEvidenceSelector {
  select(
    retrieved: readonly RetrievedContentChunk[],
    options?: ContentEvidenceSelectionOptions,
  ): readonly ContentEvidence[];
}

interface SelectedCandidate {
  chunk: RetrievedContentChunk;
  inputIndex: number;
}

const DEFAULT_MAX_CHUNKS = 4;
const DEFAULT_MAX_CHARACTERS = 2_400;

function parseChunkOrder(chunkId: string): number | null {
  const match = /^chunk-(\d+)$/i.exec(chunkId);
  if (!match) {
    return null;
  }

  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function candidateSignature(chunk: RetrievedContentChunk): string {
  return [
    normalizeRetrievalText(chunk.chunk.text),
    chunk.chunk.blockIds.join(','),
  ].join('|');
}

function candidateOrder(candidate: SelectedCandidate): number {
  return parseChunkOrder(candidate.chunk.chunk.id) ?? candidate.inputIndex;
}

export class DeterministicContentEvidenceSelector implements ContentEvidenceSelector {
  select(
    retrieved: readonly RetrievedContentChunk[],
    options: ContentEvidenceSelectionOptions = {},
  ): readonly ContentEvidence[] {
    if (retrieved.length === 0) {
      return [];
    }

    const maxChunks = typeof options.maxChunks === 'number' && Number.isFinite(options.maxChunks)
      ? Math.max(0, Math.trunc(options.maxChunks))
      : DEFAULT_MAX_CHUNKS;
    const maxCharacters = typeof options.maxCharacters === 'number' && Number.isFinite(options.maxCharacters)
      ? Math.max(0, Math.trunc(options.maxCharacters))
      : DEFAULT_MAX_CHARACTERS;

    if (maxChunks === 0) {
      return [];
    }

    const sorted = retrieved
      .map((chunk, inputIndex) => ({ chunk, inputIndex }))
      .sort((left, right) => {
        const scoreDelta = right.chunk.score - left.chunk.score;
        return scoreDelta !== 0 ? scoreDelta : left.inputIndex - right.inputIndex;
      });

    const selected: SelectedCandidate[] = [];
    const seenChunkIds = new Set<string>();
    const seenSignatures = new Set<string>();
    const selectedBlockIds = new Set<string>();
    let selectedCharacters = 0;

    for (const candidate of sorted) {
      const chunkId = candidate.chunk.chunk.id;
      if (seenChunkIds.has(chunkId)) {
        continue;
      }

      const signature = candidateSignature(candidate.chunk);
      if (seenSignatures.has(signature)) {
        continue;
      }

      const overlaps = candidate.chunk.chunk.blockIds.some((blockId) => selectedBlockIds.has(blockId));
      if (overlaps) {
        continue;
      }

      const projectedCharacters = selectedCharacters + candidate.chunk.chunk.text.length;
      if (selected.length > 0 && projectedCharacters > maxCharacters) {
        break;
      }

      seenChunkIds.add(chunkId);
      seenSignatures.add(signature);
      for (const blockId of candidate.chunk.chunk.blockIds) {
        selectedBlockIds.add(blockId);
      }
      selectedCharacters = projectedCharacters;
      selected.push(candidate);

      if (selected.length >= maxChunks) {
        break;
      }
    }

    return selected
      .sort((left, right) => candidateOrder(left) - candidateOrder(right))
      .map(({ chunk }) => ({
        chunkId: chunk.chunk.id,
        blockIds: chunk.chunk.blockIds,
        text: chunk.chunk.text,
        score: chunk.score,
        matchedTerms: chunk.matchedTerms,
      }));
  }
}

export const defaultContentEvidenceSelector = new DeterministicContentEvidenceSelector();

