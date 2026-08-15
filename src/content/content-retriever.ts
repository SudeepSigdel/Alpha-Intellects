import type { PageContentSnapshot } from '../contracts/page-content-schema';
import type { ContentChunk } from './content-chunker';

export interface ContentRetrievalQuery {
  query: string;
  limit?: number;
}

export interface RetrievedContentChunk {
  chunk: ContentChunk;
  score: number;
  matchedTerms: readonly string[];
  retrievalSource?: 'lexical' | 'embedding' | 'hybrid';
  lexicalScore?: number;
  semanticScore?: number;
  combinedScore?: number;
}

export interface ContentRetriever {
  retrieve(
    query: ContentRetrievalQuery,
    snapshot: PageContentSnapshot,
    chunks?: readonly ContentChunk[],
  ): readonly RetrievedContentChunk[] | Promise<readonly RetrievedContentChunk[]>;
}
