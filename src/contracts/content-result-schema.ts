import type { ContentFilterResult } from '../content/content-filter';
import type { ContentSnapshot } from './content-schema';

/**
 * Deterministic, serializable output of the content-display branch. The side
 * panel renders exactly this state; no model output or live DOM is referenced
 * after the snapshot is captured.
 */
export interface ContentModeResult {
  mode: 'content';
  prompt: string;
  snapshot: ContentSnapshot;
  filter: ContentFilterResult;
  /** Rendered, filter-aware display text shown in the read-only content panel. */
  displayText: string;
}
