import type { ContentBlock, ContentBlockType, ContentSnapshot } from '../contracts/content-schema';

export interface ContentFilterResult {
  snapshotId: string;
  prompt: string;
  filtered: boolean;
  blocks: readonly ContentBlock[];
  reason?: string;
}

interface RankedBlock {
  block: ContentBlock;
  score: number;
}

const MIN_BLOCK_SCORE = 2;

const VAGUE_PROMPT_PATTERN =
  /^(summar|overview|about|explain|describe|tell me about|what is this page|what's this page|what is the page|what's the page|general|main idea|whole page|full page|everything)\b/i;

const STOPWORD_SET = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'of', 'for', 'to',
  'in', 'on', 'at', 'by', 'with', 'from', 'up', 'about', 'into', 'through',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do',
  'does', 'did', 'will', 'would', 'can', 'could', 'should', 'shall', 'may',
  'might', 'must', 'it', 'its', 'this', 'that', 'these', 'those', 'my', 'your',
  'our', 'their', 'what', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why',
  'how', 'i', 'you', 'we', 'they', 'he', 'she', 'me', 'him', 'her', 'us', 'them',
  'me', 'not', 'no', 'yes', 'just', 'please', 'page', 'me', 'tell', 'read',
  'summarize', 'summarise', 'explain', 'describe', 'give', 'get', 'show',
  'hi', 'hello', 'hey', 'thanks', 'thank', 'welcome',
]);

const BOILERPLATE_PATTERN =
  /cookie|consent|advert|sponsor|promo|tracking|analytics|social|share|newsletter|subscribe|sidebar|breadcrumb|pagination|comment|footer|header|nav|menu|modal|popup|overlay|toast|notification|sign in|sign up|log in|login|log out|logout|accept all|privacy policy|terms of service/i;

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOPWORD_SET.has(token));
}

/**
 * Light deterministic stemming: two words match when they share a long common
 * prefix and differ by only a short suffix (price/pricing, install/installing)
 * but not when they only share a tiny common root (cat/catalog).
 */
function termsMatch(term: string, word: string): boolean {
  if (term === word) {
    return true;
  }
  let shared = 0;
  while (
    shared < term.length &&
    shared < word.length &&
    term[shared] === word[shared]
  ) {
    shared += 1;
  }
  if (shared < 4) {
    return false;
  }
  return Math.abs(term.length - word.length) <= 4;
}

function scoreTermCount(query: string, haystack: string): number {
  const tokens = tokenize(query);
  if (tokens.length === 0) {
    return 0;
  }
  const words = new Set(normalizeText(haystack).split(/\s+/));
  return tokens.filter((token) => {
    if (words.has(token)) {
      return true;
    }
    for (const word of words) {
      if (word.length >= 3 && termsMatch(token, word)) {
        return true;
      }
    }
    return false;
  }).length;
}

function isVague(prompt: string): boolean {
  const tokens = tokenize(prompt);
  return tokens.length === 0 || VAGUE_PROMPT_PATTERN.test(prompt.trim());
}

function isBoilerplateText(text: string): boolean {
  return BOILERPLATE_PATTERN.test(normalizeText(text));
}

/** Text without a markdown link's href, so link labels score like plain text. */
function linkLabel(text: string): string {
  const match = normalizeText(text).match(/^\[([^\]]+)\]\([^)]+\)$/);
  return match ? match[1] : text;
}

function blockMatches(block: ContentBlock, query: string): number {
  const tokens = tokenize(query);
  if (tokens.length === 0) {
    return 0;
  }

  const scoreByType = {
    heading: 4,
    paragraph: 2,
    list: 2,
    table: 2,
    quote: 2,
    section: 2,
  } satisfies Record<ContentBlockType, number>;
  let score = 0;

  const blockScore = (text: string, multiplier: number): number =>
    scoreTermCount(query, linkLabel(text)) * multiplier;

  if (block.type === 'heading' || block.type === 'section') {
    score += blockScore(block.text ?? '', scoreByType.heading);
  } else if (block.type === 'list') {
    score += (block.items ?? []).reduce((sum, item) => sum + blockScore(item, scoreByType.list), 0);
  } else if (block.type === 'table') {
    const rows = block.items ?? [];
    score += rows.reduce((sum, row) => sum + blockScore(row, scoreByType.table), 0);
    if (rows.length > 0 && scoreTermCount(query, linkLabel(rows[0])) > 0) {
      score += 2;
    }
  } else {
    score += blockScore(block.text ?? '', scoreByType.paragraph);
  }

  return score;
}

function blockText(block: ContentBlock): string {
  if (block.items && block.items.length > 0) {
    return block.items.map((item) => linkLabel(item)).join(' ');
  }
  return linkLabel(block.text ?? '');
}

export function filterContentByPrompt(snapshot: ContentSnapshot, prompt: string): ContentFilterResult {
  const trimmedPrompt = prompt.trim();

  if (!trimmedPrompt) {
    return {
      snapshotId: snapshot.snapshotId,
      prompt: trimmedPrompt,
      filtered: false,
      blocks: snapshot.blocks,
      reason: 'empty prompt',
    };
  }

  if (isVague(trimmedPrompt)) {
    return {
      snapshotId: snapshot.snapshotId,
      prompt: trimmedPrompt,
      filtered: false,
      blocks: snapshot.blocks,
      reason: 'prompt is too vague or broad',
    };
  }

  const scored = snapshot.blocks.map<RankedBlock>((block) => ({
    block,
    score: blockMatches(block, trimmedPrompt),
  }));

  const matched = scored
    .filter((entry) => entry.score > 0)
    .filter((entry) => !isBoilerplateText(blockText(entry.block)));
  if (matched.length === 0) {
    return {
      snapshotId: snapshot.snapshotId,
      prompt: trimmedPrompt,
      filtered: false,
      blocks: snapshot.blocks,
      reason: 'no meaningful matches',
    };
  }

  const kept = matched.filter((entry) => entry.score >= MIN_BLOCK_SCORE);
  if (kept.length === 0) {
    return {
      snapshotId: snapshot.snapshotId,
      prompt: trimmedPrompt,
      filtered: false,
      blocks: snapshot.blocks,
      reason: 'matching confidence too low',
    };
  }
  if (kept.length >= snapshot.blocks.length) {
    return {
      snapshotId: snapshot.snapshotId,
      prompt: trimmedPrompt,
      filtered: false,
      blocks: snapshot.blocks,
      reason: 'matches span the whole tree',
    };
  }

  const deduped: ContentBlock[] = [];
  const seenSignatures = new Set<string>();
  for (const { block } of kept) {
    const signature = normalizeText(blockText(block));
    if (!seenSignatures.has(signature)) {
      seenSignatures.add(signature);
      deduped.push(block);
    }
  }

  return {
    snapshotId: snapshot.snapshotId,
    prompt: trimmedPrompt,
    filtered: true,
    blocks: deduped,
  };
}
