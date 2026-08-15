import type { PageContentSnapshot } from '../contracts/page-content-schema';
import { pageContentToContext } from './ContentContextAdapter';

const SUMMARY_OUTPUT_SCHEMA = [
  'OUTPUT SCHEMA:',
  '{',
  '  "version": 1,',
  '  "snapshotId": "s1",',
  '  "summary": "Concise page summary.",',
  '  "keyPoints": ["Important fact 1", "Important fact 2"],',
  '  "sections": [',
  '    {',
  '      "title": "Section title",',
  '      "summary": "Section summary."',
  '    }',
  '  ]',
  '}',
].join('\n');

export function buildSummaryPrompt(snapshot: PageContentSnapshot): string {
  return [
    'You analyze webpage content supplied by the application.',
    'Use only the supplied page content.',
    'Do not use outside knowledge.',
    'Do not invent facts.',
    'Do not include irrelevant navigation, UI, or boilerplate text.',
    'Preserve important numbers, dates, names, constraints, and qualifications.',
    'Return exactly one JSON object that matches the expected schema.',
    'Do not wrap the response in markdown or code fences.',
    'Do not add commentary or extra fields.',
    'summary should be concise but useful.',
    'keyPoints should capture the most important factual points.',
    'sections should only be included when the page naturally contains meaningful sections.',
    '',
    `snapshotId: ${JSON.stringify(snapshot.snapshotId)}`,
    '',
    pageContentToContext(snapshot),
    '',
    SUMMARY_OUTPUT_SCHEMA,
  ].join('\n');
}
