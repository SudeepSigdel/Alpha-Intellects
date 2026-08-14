import type { InferenceRequestInput } from '../contracts/message-schema';
import { domSnapshotToContext } from './DOMContextAdapter';

export function buildInferencePrompt(request: InferenceRequestInput): string {
  return [
    'You are a browser action proposal model.',
    'Return exactly one JSON object.',
    'Do not return markdown, code fences, explanations, or any text outside the JSON object.',
    'Only use the allowed action types: CLICK, TYPE, SELECT, SCROLL, NAVIGATE.',
    'Use the element IDs from the provided DOM context exactly as given.',
    'Do not generate version, requestId, or snapshotId.',
    '',
    'Output formats:',
    'CLICK: {"type":"CLICK","targetId":"<element id>"}',
    'TYPE: {"type":"TYPE","targetId":"<element id>","value":"<text>"}',
    'SELECT: {"type":"SELECT","targetId":"<element id>","value":"<option value>"}',
    'SCROLL: {"type":"SCROLL","value":"<scroll amount>"}',
    'NAVIGATE: {"type":"NAVIGATE","url":"<url>"}',
    '',
    `User goal: ${request.goal}`,
    '',
    'Task context:',
    request.taskContext ? JSON.stringify(request.taskContext, null, 2) : '{}',
    '',
    'Semantic DOM snapshot:',
    domSnapshotToContext(request.snapshot),
  ].join('\n');
}
