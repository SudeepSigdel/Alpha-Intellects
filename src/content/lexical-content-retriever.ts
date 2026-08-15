import type { PageContentSnapshot } from '../contracts/page-content-schema';
import { defaultContentChunker, type ContentChunk, type ContentChunker } from './content-chunker';
import {
  countTokenFrequency,
  normalizeRetrievalText,
  tokenizeRetrievalQuery,
  tokenizeRetrievalText,
} from './content-normalizer';
import type { ContentRetrievalQuery, ContentRetriever, RetrievedContentChunk } from './content-retriever';

const DEFAULT_LIMIT = 12;

function uniqueTerms(terms: readonly string[]): string[] {
  return terms.filter((term, index) => terms.indexOf(term) === index);
}

function exactPhraseBonus(haystack: string, needle: string, baseBonus: number): number {
  return haystack.includes(needle) ? baseBonus + Math.min(needle.length * 4, 200) : 0;
}

function tokenPositionMap(tokens: readonly string[]): Map<string, number[]> {
  const positions = new Map<string, number[]>();
  tokens.forEach((token, index) => {
    const list = positions.get(token);
    if (list) {
      list.push(index);
      return;
    }
    positions.set(token, [index]);
  });
  return positions;
}

function proximityBonus(queryTerms: readonly string[], positions: Map<string, number[]>): number {
  const firstPositions: number[] = [];

  for (const term of queryTerms) {
    const occurrences = positions.get(term);
    if (!occurrences || occurrences.length === 0) {
      continue;
    }

    firstPositions.push(occurrences[0]);
  }

  if (firstPositions.length < 2) {
    return 0;
  }

  const span = Math.max(...firstPositions) - Math.min(...firstPositions);
  return Math.max(0, 80 - span * 8);
}

function scoreChunk(
  query: string,
  snapshot: PageContentSnapshot,
  chunk: ContentChunk,
): { score: number; matchedTerms: string[] } {
  const normalizedQuery = normalizeRetrievalText(query);
  if (normalizedQuery.length === 0) {
    return { score: 0, matchedTerms: [] };
  }

  const queryTerms = tokenizeRetrievalQuery(query);
  const scoringTerms = queryTerms.length > 0 ? queryTerms : tokenizeRetrievalText(query);
  const chunkText = normalizeRetrievalText(chunk.text);
  const headingText = normalizeRetrievalText(chunk.heading ?? '');
  const titleText = normalizeRetrievalText(snapshot.title);
  const chunkTokens = tokenizeRetrievalText(chunk.text);
  const headingTokens = tokenizeRetrievalText(chunk.heading ?? '');
  const titleTokens = tokenizeRetrievalText(snapshot.title);
  const chunkFrequencies = countTokenFrequency(chunkTokens);
  const headingFrequencies = countTokenFrequency(headingTokens);
  const titleFrequencies = countTokenFrequency(titleTokens);
  const matchedTerms = new Set<string>();

  let score = 0;

  score += exactPhraseBonus(chunkText, normalizedQuery, 1_000);
  score += exactPhraseBonus(headingText, normalizedQuery, 600);
  score += exactPhraseBonus(titleText, normalizedQuery, 300);

  const chunkPositions = tokenPositionMap(chunkTokens);

  for (const term of scoringTerms) {
    const chunkCount = chunkFrequencies.get(term) ?? 0;
    const headingCount = headingFrequencies.get(term) ?? 0;
    const titleCount = titleFrequencies.get(term) ?? 0;
    const totalCount = chunkCount + headingCount + titleCount;

    if (totalCount === 0) {
      continue;
    }

    matchedTerms.add(term);
    score += chunkCount > 0 ? 80 : 0;
    score += headingCount > 0 ? 120 : 0;
    score += titleCount > 0 ? 40 : 0;
    if (chunkCount > 1) {
      score += (chunkCount - 1) * 12;
    }
  }

  score += proximityBonus(scoringTerms.filter((term) => chunkFrequencies.has(term)), chunkPositions);

  return {
    score,
    matchedTerms: uniqueTerms([...matchedTerms]),
  };
}

function normalizeLimit(limit: number | undefined): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) {
    return DEFAULT_LIMIT;
  }

  const normalized = Math.trunc(limit);
  return normalized > 0 ? normalized : 0;
}

export class LexicalContentRetriever implements ContentRetriever {
  constructor(private readonly chunker: ContentChunker = defaultContentChunker) {}

  retrieve(
    query: ContentRetrievalQuery,
    snapshot: PageContentSnapshot,
    chunks?: readonly ContentChunk[],
  ): readonly RetrievedContentChunk[] {
    const normalizedQuery = query.query.trim();
    if (normalizedQuery.length === 0) {
      return [];
    }

    const sourceChunks = chunks ?? this.chunker.chunk(snapshot);
    if (sourceChunks.length === 0) {
      return [];
    }

    const scored = sourceChunks
      .map((chunk, index) => {
        const result = scoreChunk(normalizedQuery, snapshot, chunk);
        return {
          chunk,
          score: result.score,
          matchedTerms: result.matchedTerms,
          index,
        };
      })
      .filter((entry) => entry.score > 0)
      .sort((left, right) => {
        const scoreDelta = right.score - left.score;
        return scoreDelta !== 0 ? scoreDelta : left.index - right.index;
      });

    const limit = normalizeLimit(query.limit);
    if (limit === 0) {
      return [];
    }

    return scored.slice(0, limit).map(({ chunk, score, matchedTerms }) => ({
      chunk,
      score,
      matchedTerms,
    }));
  }
}

export const defaultContentRetriever = new LexicalContentRetriever();

