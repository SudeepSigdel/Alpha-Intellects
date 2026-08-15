const UNICODE_PUNCTUATION_MAP: Readonly<Record<string, string>> = {
  '\u00A0': ' ',
  '\u2007': ' ',
  '\u202F': ' ',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2013': '-',
  '\u2014': '-',
  '\u2212': '-',
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201B': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u201F': '"',
  '\u2026': '...',
};

const DIACRITIC_PATTERN = /[\u0300-\u036f]/g;
const NON_ALNUM_PATTERN = /[^a-z0-9]+/g;
const WHITESPACE_PATTERN = /\s+/g;

const STOP_WORDS = new Set([
  'a',
  'about',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'can',
  'could',
  'do',
  'does',
  'for',
  'from',
  'had',
  'has',
  'have',
  'how',
  'i',
  'in',
  'is',
  'it',
  'may',
  'me',
  'might',
  'must',
  'my',
  'of',
  'on',
  'or',
  'our',
  'should',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'to',
  'up',
  'us',
  'was',
  'we',
  'what',
  'when',
  'where',
  'which',
  'who',
  'why',
  'will',
  'with',
  'would',
  'you',
]);

function applyUnicodePunctuationMap(value: string): string {
  let output = value;
  for (const [from, to] of Object.entries(UNICODE_PUNCTUATION_MAP)) {
    output = output.replaceAll(from, to);
  }
  return output;
}

function normalizeUnicode(value: string): string {
  try {
    return value.normalize('NFKD').replace(DIACRITIC_PATTERN, '');
  } catch {
    return value;
  }
}

export function normalizeRetrievalText(value: string): string {
  if (value.length === 0) {
    return '';
  }

  const normalized = applyUnicodePunctuationMap(normalizeUnicode(value))
    .toLowerCase()
    .replace(/[\r\n\t]+/g, ' ')
    .replace(NON_ALNUM_PATTERN, ' ')
    .replace(WHITESPACE_PATTERN, ' ')
    .trim();

  return normalized;
}

export function tokenizeRetrievalText(value: string): string[] {
  const normalized = normalizeRetrievalText(value);
  if (normalized.length === 0) {
    return [];
  }

  return normalized.split(' ').filter((token) => token.length > 0);
}

export function tokenizeRetrievalQuery(query: string): string[] {
  const tokens = tokenizeRetrievalText(query);
  const filtered = tokens.filter((token) => !STOP_WORDS.has(token) && token.length > 1);

  return (filtered.length > 0 ? filtered : tokens)
    .filter((token, index, array) => array.indexOf(token) === index);
}

export function countTokenFrequency(tokens: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return counts;
}

