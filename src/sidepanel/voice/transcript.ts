export interface TaskTextSelection {
  value: string;
  start: number;
  end: number;
}

export interface TranscriptInsertionSession {
  originalValue: string;
  before: string;
  after: string;
  originalStart: number;
  originalEnd: number;
}

export interface TranscriptRenderResult {
  value: string;
  caret: number;
  insertedText: string;
}

const WORD_CHARACTER = /[\p{L}\p{N}]/u;
const TRAILING_PUNCTUATION = /[.!?,;:]/u;

export function createTranscriptInsertionSession(selection: TaskTextSelection): TranscriptInsertionSession {
  const start = Math.max(0, Math.min(selection.start, selection.value.length));
  const end = Math.max(start, Math.min(selection.end, selection.value.length));
  return {
    originalValue: selection.value,
    before: selection.value.slice(0, start),
    after: selection.value.slice(end),
    originalStart: start,
    originalEnd: end,
  };
}

export function combineTranscript(finalText: string, interimText: string): string {
  const finalPart = finalText.trim();
  const interimPart = interimText.trim();
  if (!finalPart) return interimPart;
  if (!interimPart) return finalPart;
  return `${finalPart} ${interimPart}`;
}

export function renderTranscriptInsertion(
  session: TranscriptInsertionSession,
  finalText: string,
  interimText = '',
): TranscriptRenderResult {
  const spoken = combineTranscript(finalText, interimText);
  if (!spoken) {
    return { value: session.originalValue, caret: session.originalStart, insertedText: '' };
  }

  const beforeLast = session.before.at(-1) ?? '';
  const spokenFirst = spoken.at(0) ?? '';
  const spokenLast = spoken.at(-1) ?? '';
  const afterFirst = session.after.at(0) ?? '';

  const leadingSpace = beforeLast && !/\s/u.test(beforeLast) && WORD_CHARACTER.test(beforeLast) && WORD_CHARACTER.test(spokenFirst) ? ' ' : '';
  const trailingSpace = afterFirst
    && !/\s/u.test(afterFirst)
    && (WORD_CHARACTER.test(spokenLast) || TRAILING_PUNCTUATION.test(spokenLast))
    && WORD_CHARACTER.test(afterFirst)
    ? ' '
    : '';
  const insertedText = `${leadingSpace}${spoken}${trailingSpace}`;
  const value = `${session.before}${insertedText}${session.after}`;

  return {
    value,
    caret: session.before.length + leadingSpace.length + spoken.length,
    insertedText,
  };
}
