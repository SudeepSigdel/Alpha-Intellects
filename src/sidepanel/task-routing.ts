import type { ContentTaskType } from '../contracts/page-understanding-schema';

export type AgentTaskMode = 'CONTENT_ONLY' | 'BROWSER_ACTION' | 'MIXED';

export interface AgentTaskRoute {
  mode: AgentTaskMode;
  retrievalTask: ContentTaskType | null;
  retrievalQuery: string;
  decisionQuery: string | null;
  browserGoal: string;
}

const ACTION_CUES =
  /^(?:click|double[-\s]?click|tap|press|type|enter|fill|input|select|choose|pick|check|uncheck|toggle|submit|send|compose|draft|deliver|navigate|go to|open|scroll|drag|drop|hover|focus|refresh|reload|download|upload|delete|remove|clear|close|login|log in|sign in|sign up|register)\b/i;

const CONTENT_CUES =
  /\b(?:summariz(?:e|e)?|summaris(?:e|e)?|read|extract|explain|describe|overview|outline|tell me about|tell me the price|price of|cost of|how much|what does (?:this|the) page say about|what does (?:this|the) site say about|what is|what are|what's|what's the|meaning|mean|key points|main points|main idea|tldr|list the|list all|compare|analy[sz]|interpret|translate|define|understand|paraphrase|rewrite|preview|contents? of|index|highlight|gist|digest|find|answer)\b/i;

const INTERACTIVE_TARGET_CUES =
  /\b(?:button|link|menu|dropdown|tab|checkbox|radio|option|select|form|field|input|box|textfield|text box|search box|textarea)\b/i;

const QUESTION_CUES =
  /(?:\?|^\s*(?:what|who|when|where|why|how|is|are|do|does|can|could|should|would|will)\b)/i;

function splitSentences(goal: string): string[] {
  return goal
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function stripLeadingConnector(value: string): string {
  return value
    .replace(/^(?:then|and then|and|so|next|after that)[,:]?\s+/i, '')
    .trim();
}

function stripLeadingContentRequest(value: string): string {
  return value
    .replace(/^(?:find|search for|look up|locate|summarize|summarise|answer|read|extract|explain|describe|tell me about|what is|what are|what's|what's the)\b[:\s-]*/i, '')
    .trim();
}

function extractConditionalClause(sentence: string): { condition: string; action: string | null } | null {
  const normalized = sentence.trim().replace(/[.!?]+$/, '');
  const clauseMatch = normalized.match(/^(?:if|when|once|after|unless)\b\s+(.+)$/i);
  if (!clauseMatch) {
    return null;
  }

  const body = clauseMatch[1].trim();
  const parts = body.split(/\b(?:and then|then)\b|,\s*/i).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) {
    return null;
  }

  return {
    condition: parts[0],
    action: parts.slice(1).join(' ').trim(),
  };
}

function findContentSentence(sentences: readonly string[]): string | null {
  return sentences.find((sentence) => CONTENT_CUES.test(sentence)) ?? null;
}

function findActionSentence(sentences: readonly string[]): string | null {
  return sentences.find((sentence) =>
    ACTION_CUES.test(sentence)
    || /\b(?:and|then|and then|next|after that)\b.*\b(?:click|double[-\s]?click|tap|press|type|enter|fill|input|select|choose|pick|check|uncheck|toggle|submit|send|compose|draft|deliver|navigate|go to|open|scroll|drag|drop|hover|focus|refresh|reload|download|upload|delete|remove|clear|close|login|log in|sign in|sign up|register)\b/i.test(sentence),
  ) ?? null;
}

function hasInteractiveTargetCue(query: string): boolean {
  return INTERACTIVE_TARGET_CUES.test(query);
}

function classifyContentTask(query: string): ContentTaskType {
  const text = normalize(query);
  if (/\b(?:summari[sz]e?|overview|outline|tldr|digest)\b/.test(text)) {
    return 'SUMMARIZE';
  }

  if (/\b(?:find where|where (?:the )?(?:page|site) discusses|find the page|find the section|find the policy|find the pricing|find the refund|find the cancellation|look for)\b/i.test(text)) {
    return 'FIND_CONTENT';
  }

  if (/\b(?:what does (?:this|the) page say about|what does (?:this|the) site say about|tell me about|tell me the price|what is|what are|what's|what's the|how much|how long|who|when|where|why|how|is|are|do|does|can|could|should|would|will)\b/i.test(text) || QUESTION_CUES.test(text)) {
    return 'ANSWER_FROM_PAGE';
  }

  return 'FIND_CONTENT';
}

function selectRetrievalQuery(goal: string, contentSentence: string | null, decisionQuery: string | null): string {
  const candidate = contentSentence ?? decisionQuery ?? goal;
  return stripLeadingContentRequest(candidate).trim() || goal;
}

function selectBrowserGoal(goal: string, actionSentence: string | null, conditionalAction: string | null): string {
  return stripLeadingConnector(actionSentence ?? conditionalAction ?? goal).trim() || goal;
}

export function routeAgentTask(goal: string): AgentTaskRoute {
  const trimmed = goal.trim();
  const sentences = splitSentences(trimmed);
  const contentSentence = findContentSentence(sentences);
  const actionSentence = findActionSentence(sentences);
  const conditional = sentences
    .map(extractConditionalClause)
    .find((value): value is NonNullable<typeof value> => value !== null)
    ?? extractConditionalClause(trimmed);

  const hasContent = contentSentence !== null || CONTENT_CUES.test(trimmed);
  const hasAction = actionSentence !== null;

  if (hasContent && !hasAction && /^(?:find|search for|look up)\b/i.test(trimmed) && hasInteractiveTargetCue(trimmed)) {
    return {
      mode: 'MIXED',
      retrievalTask: classifyContentTask(contentSentence ?? trimmed),
      retrievalQuery: selectRetrievalQuery(trimmed, contentSentence, null),
      decisionQuery: null,
      browserGoal: trimmed,
    };
  }

  if (!hasContent && hasAction) {
    return {
      mode: 'BROWSER_ACTION',
      retrievalTask: null,
      retrievalQuery: trimmed,
      decisionQuery: null,
      browserGoal: trimmed,
    };
  }

  if (hasContent && !hasAction && conditional === null) {
    const retrievalTask = classifyContentTask(contentSentence ?? trimmed);
    const retrievalQuery = selectRetrievalQuery(trimmed, contentSentence, null);
    return {
      mode: 'CONTENT_ONLY',
      retrievalTask,
      retrievalQuery,
      decisionQuery: null,
      browserGoal: '',
    };
  }

  const retrievalTask = classifyContentTask(contentSentence ?? trimmed);
  const retrievalQuery = selectRetrievalQuery(trimmed, contentSentence, conditional?.condition ?? null);
  const browserGoal = selectBrowserGoal(trimmed, actionSentence, conditional?.action ?? null);

  return {
    mode: 'MIXED',
    retrievalTask,
    retrievalQuery,
    decisionQuery: conditional?.condition ?? null,
    browserGoal,
  };
}

export function isQuestionLike(query: string): boolean {
  return QUESTION_CUES.test(query);
}
