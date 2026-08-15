import type { PageContentSnapshot } from '../contracts/page-content-schema';
import { pageContentToContext } from './ContentContextAdapter';
import type { ContentEvidence } from '../content/content-evidence-selector';
import { contentEvidenceToContext } from './ContentEvidenceAdapter';

const CONTENT_FIND_OUTPUT_SCHEMA = [
  'OUTPUT SCHEMA:',
  '{',
  '  "version": 1,',
  '  "snapshotId": "s1",',
  '  "matches": [',
  '    {',
  '      "blockId": "c2",',
  '      "relevance": "high",',
  '      "reason": "This block directly answers the query."',
  '    }',
  '  ]',
  '}',
].join('\n');

export function buildContentFindPrompt(query: string, snapshot: PageContentSnapshot): string {
  const normalizedQuery = query.trim();

  return [
    'You identify the page content blocks that best answer a user query.',
    'Use only the supplied page content.',
    'Do not use outside knowledge.',
    'Do not invent facts.',
    'Do not reference block IDs that are not present in the supplied content.',
    'Do not include irrelevant navigation, UI, or boilerplate text.',
    'Return exactly one JSON object that matches the expected schema.',
    'Do not wrap the response in markdown or code fences.',
    'Do not add commentary or extra fields.',
    'matches should contain only blocks that are relevant to the query.',
    'relevance must be one of high, medium, or low.',
    'reason should briefly explain why the block is relevant.',
    '',
    `snapshotId: ${JSON.stringify(snapshot.snapshotId)}`,
    `query: ${JSON.stringify(normalizedQuery)}`,
    '',
    pageContentToContext(snapshot),
    '',
    CONTENT_FIND_OUTPUT_SCHEMA,
  ].join('\n');
}

export function buildRetrievedContentFindPrompt(
  query: string,
  snapshot: PageContentSnapshot,
  evidence: readonly ContentEvidence[],
): string {
  const normalizedQuery = query.trim();

  return [
    'You identify the content blocks that best answer a user query.',
    'Use only the supplied evidence blocks.',
    'Do not use outside knowledge.',
    'Do not invent block IDs.',
    'Only reference block IDs that appear in the supplied evidence.',
    'Return exactly one JSON object that matches the expected schema.',
    'Do not wrap the response in markdown or code fences.',
    'Do not add commentary or extra fields.',
    'relevance is your assessment of the evidence, not a retrieval score.',
    'snapshotId is trusted application metadata and must match the supplied snapshot.',
    '',
    `snapshotId: ${JSON.stringify(snapshot.snapshotId)}`,
    `query: ${JSON.stringify(normalizedQuery)}`,
    '',
    contentEvidenceToContext(normalizedQuery, snapshot, evidence),
    '',
    CONTENT_FIND_OUTPUT_SCHEMA,
  ].join('\n');
}
