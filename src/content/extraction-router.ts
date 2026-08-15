export type PromptMode = 'ELEMENTS' | 'CONTENT';

const ACTION_VERBS =
  /\b(?:click|double[-\s]?click|tap|press|type|enter|fill|input|select|choose|pick|set|check|uncheck|toggle|submit|send|compose|draft|deliver|navigate|go to|open|scroll|drag|drop|hover|focus|refresh|reload|download|upload|delete|remove|clear|close|login|log in|sign in|sign up|register|search for|look up|find the field|find the button|press enter)\b/i;

const CONTENT_VERBS =
  /\b(?:summariz(?:e|e)?|summaris(?:e|e)?|read|extract|explain|describe|overview|outline|tell me about|what is|what are|what's|meaning|mean|key points|main points|main idea|tldr|list the|list all|compare|analy[sz]|interpret|translate|define|understand|paraphrase|rewrite|preview|contents? of|index|highlight|gist|digest)\b/i;

const CONTENT_NOUNS =
  /\b(?:content|article|text|paragraph|page|document|section|heading|table|quote|list|main body|body text|information|details?|points?|highlights?|summary|overview|answer)\b/i;

const VAGUE_PROMPTS =
  /^(?:what|what's|whats|about|explain|describe|summar|read|tell|show|give|list|extract|understand|overview|outline|general|main idea|key points|contents?)\b/i;

const ACTION_NOUNS =
  /\b(?:button|link|menu|dropdown|form field|field|input box|text box|checkbox|radio|option|select|tab|list item|submit|send)\b/i;

/**
 * Deterministic prompt-mode router.
 *
 * Decides, from the raw prompt text alone, whether the prompt runs the
 * browser/action flow (ELEMENTS) or the content-display flow (CONTENT). The
 * router never invokes the SLM, never inspects the DOM, and keeps no hidden
 * state: the same prompt always produces the same mode.
 *
 * Rules (evaluated in order, first match wins):
 * 1. Explicit action verbs (click, type, fill, submit, send, navigate, …)
 *    always route to ELEMENTS, even when content words appear nearby.
 * 2. Explicit content verbs (summarize, read, extract, explain, describe, …)
 *    route to CONTENT.
 * 3. Empty or non-actionable prompts fall back to CONTENT, so a vague request
 *    displays the broader content tree instead of running an unrequested
 *    browser action.
 */
export function classifyPromptMode(prompt: string): PromptMode {
  const text = prompt.trim();
  if (!text) {
    return 'CONTENT';
  }

  if (ACTION_VERBS.test(text)) {
    return 'ELEMENTS';
  }

  if (CONTENT_VERBS.test(text) || CONTENT_NOUNS.test(text)) {
    return 'CONTENT';
  }

  if (VAGUE_PROMPTS.test(text) || !ACTION_NOUNS.test(text)) {
    return 'CONTENT';
  }

  return 'ELEMENTS';
}
