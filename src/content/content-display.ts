import { filterContentByPrompt } from './content-filter';
import { renderContentFilterResult } from './content-render';
import type { ContentSnapshot } from '../contracts/content-schema';
import type { ContentModeResult } from '../contracts/content-result-schema';

/**
 * Deterministic content-display pipeline.
 *
 * Extracts are done by the caller (ExtensionController.extractContentSnapshot);
 * this module owns the pure, serializable half of the content branch: filter
 * the extracted snapshot against the prompt, render the filtered blocks to
 * display text, and package everything into one content-mode result.
 *
 * The SLM task planner and the browser action planner are never invoked in
 * this branch — a content-mode run produces this result and nothing else.
 */
export function buildContentModeResult(
  prompt: string,
  snapshot: ContentSnapshot,
): ContentModeResult {
  const filter = filterContentByPrompt(snapshot, prompt);
  const displayText = renderContentFilterResult(filter);

  return {
    mode: 'content',
    prompt,
    snapshot,
    filter,
    displayText,
  };
}
