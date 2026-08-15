import type { PageContentSnapshot } from '../contracts/page-content-schema';
import type { ContentEvidence } from '../content/content-evidence-selector';
import { contentEvidenceToContext } from './ContentEvidenceAdapter';

const PAGE_ANSWER_OUTPUT_SCHEMA = [
  'OUTPUT SCHEMA:',
  '{',
  '  "version": 1,',
  '  "snapshotId": "s1",',
  '  "answer": "Concise answer grounded in the supplied evidence.",',
  '  "evidence": [',
  '    {',
  '      "blockId": "c2",',
  '      "relevance": "high",',
  '      "reason": "This block directly supports the answer."',
  '    }',
  '  ]',
  '}',
].join('\n');

export function buildPageAnswerPrompt(
  query: string,
  snapshot: PageContentSnapshot,
  evidence: readonly ContentEvidence[],
): string {
  const normalizedQuery = query.trim();

  return [
    'You answer the user\'s question using only the supplied page evidence.',
    'Use only the supplied evidence blocks.',
    'Do not use outside knowledge.',
    'Do not invent facts.',
    'Do not generate CSS selectors, XPath, JavaScript, or DOM instructions.',
    'Do not invent block IDs.',
    'Only reference block IDs that appear in the supplied evidence.',
    'If the evidence does not answer the question, say so explicitly in the answer.',
    'If no evidence supports the answer, return an empty evidence array.',
    'Return exactly one JSON object that matches the expected schema.',
    'Do not wrap the response in markdown or code fences.',
    'Do not add commentary or extra fields.',
    'The answer should be concise but useful.',
    'evidence should include only blocks that support the answer.',
    'snapshotId is trusted application metadata and must match the supplied snapshot.',
    '',
    `snapshotId: ${JSON.stringify(snapshot.snapshotId)}`,
    `query: ${JSON.stringify(normalizedQuery)}`,
    '',
    contentEvidenceToContext(normalizedQuery, snapshot, evidence),
    '',
    PAGE_ANSWER_OUTPUT_SCHEMA,
  ].join('\n');
}
