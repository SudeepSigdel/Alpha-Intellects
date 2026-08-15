import type { PageContentSnapshot } from './page-content-schema';

export const PAGE_UNDERSTANDING_SCHEMA_VERSION = 1 as const;
export type ContentTaskType = 'SUMMARIZE' | 'FIND_CONTENT' | 'ANSWER_FROM_PAGE';

export type ContentRelevance = 'high' | 'medium' | 'low';

export interface PageSummarySection {
  title: string;
  summary: string;
}

export interface PageSummary {
  version: 1;
  snapshotId: string;
  summary: string;
  keyPoints: readonly string[];
  sections?: readonly PageSummarySection[];
}

export interface ContentMatch {
  blockId: string;
  relevance: ContentRelevance;
  reason: string;
}

export interface ContentFindResult {
  version: 1;
  snapshotId: string;
  matches: readonly ContentMatch[];
}

export type PageAnswerStatus = 'insufficient_evidence';

export interface PageAnswerEvidence {
  blockId: string;
  relevance: ContentRelevance;
  reason: string;
}

export interface PageAnswer {
  version: 1;
  snapshotId: string;
  answer: string;
  evidence: readonly PageAnswerEvidence[];
  status?: PageAnswerStatus;
}

const SUMMARY_TOP_LEVEL_KEYS = ['version', 'snapshotId', 'summary', 'keyPoints'] as const;
const SUMMARY_TOP_LEVEL_KEYS_WITH_SECTIONS = [...SUMMARY_TOP_LEVEL_KEYS, 'sections'] as const;
const CONTENT_FIND_TOP_LEVEL_KEYS = ['version', 'snapshotId', 'matches'] as const;
const PAGE_ANSWER_TOP_LEVEL_KEYS = ['version', 'snapshotId', 'answer', 'evidence'] as const;
const CONTENT_RELEVANCE_VALUES: readonly ContentRelevance[] = ['high', 'medium', 'low'];
const PAGE_ANSWER_STATUSES: readonly PageAnswerStatus[] = ['insufficient_evidence'];
const MAX_SUMMARY_LENGTH = 1_000;
const MAX_KEY_POINTS = 8;
const MAX_KEY_POINT_LENGTH = 300;
const MAX_SECTIONS = 8;
const MAX_SECTION_TITLE_LENGTH = 120;
const MAX_SECTION_SUMMARY_LENGTH = 500;
const MAX_MATCHES = 20;
const MAX_REASON_LENGTH = 500;
const MAX_ANSWER_LENGTH = 1_000;
const MAX_EVIDENCE_ITEMS = 12;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expectedKeys: readonly string[]): boolean {
  const actualKeys = Object.keys(value).sort();
  const sortedExpectedKeys = [...expectedKeys].sort();

  return (
    actualKeys.length === sortedExpectedKeys.length &&
    actualKeys.every((key, index) => key === sortedExpectedKeys[index])
  );
}

function assertExactKeys(value: Record<string, unknown>, expectedKeys: readonly string[], label: string): void {
  if (!hasExactKeys(value, expectedKeys)) {
    throw new Error(`${label} must contain exactly: ${expectedKeys.join(', ')}.`);
  }
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function readText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') {
    throw new Error(`${field} must be a string.`);
  }

  const normalized = normalizeText(value);
  if (normalized.length === 0) {
    throw new Error(`${field} must not be empty.`);
  }

  if (normalized.length > maxLength) {
    throw new Error(`${field} is too long.`);
  }

  return normalized;
}

function readExactIdentifier(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${field} must be a string.`);
  }

  if (value.trim().length === 0 || value !== value.trim()) {
    throw new Error(`${field} must be a non-empty identifier.`);
  }

  return value;
}

function readSnapshotId(value: unknown, trustedSnapshotId: string): string {
  const snapshotId = readExactIdentifier(value, 'snapshotId');
  if (snapshotId !== trustedSnapshotId) {
    throw new Error('snapshotId does not match the current snapshot.');
  }

  return trustedSnapshotId;
}

function readRelevance(value: unknown): ContentRelevance {
  if (typeof value !== 'string' || !CONTENT_RELEVANCE_VALUES.includes(value as ContentRelevance)) {
    throw new Error('relevance is invalid.');
  }

  return value as ContentRelevance;
}

function readPageAnswerStatus(value: unknown): PageAnswerStatus {
  if (typeof value !== 'string' || !PAGE_ANSWER_STATUSES.includes(value as PageAnswerStatus)) {
    throw new Error('status is invalid.');
  }

  return value as PageAnswerStatus;
}

function validatePageSummarySections(value: unknown): readonly PageSummarySection[] {
  if (!Array.isArray(value)) {
    throw new Error('sections must be an array.');
  }

  if (value.length === 0) {
    throw new Error('sections must not be empty when provided.');
  }

  if (value.length > MAX_SECTIONS) {
    throw new Error(`sections must contain at most ${MAX_SECTIONS} entries.`);
  }

  return value.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`sections[${index}] must be an object.`);
    }

    assertExactKeys(entry, ['title', 'summary'], `sections[${index}]`);

    return {
      title: readText(entry.title, `sections[${index}].title`, MAX_SECTION_TITLE_LENGTH),
      summary: readText(entry.summary, `sections[${index}].summary`, MAX_SECTION_SUMMARY_LENGTH),
    };
  });
}

function validatePageSummary(value: unknown, trustedSnapshotId: string): PageSummary {
  if (!isRecord(value)) {
    throw new Error('Page summary must be a JSON object.');
  }

  const expectedKeys = Object.prototype.hasOwnProperty.call(value, 'sections')
    ? SUMMARY_TOP_LEVEL_KEYS_WITH_SECTIONS
    : SUMMARY_TOP_LEVEL_KEYS;
  assertExactKeys(value, expectedKeys, 'Page summary');

  if (value.version !== PAGE_UNDERSTANDING_SCHEMA_VERSION) {
    throw new Error('Page summary version is invalid.');
  }

  const snapshotId = readSnapshotId(value.snapshotId, trustedSnapshotId);
  const summary = readText(value.summary, 'summary', MAX_SUMMARY_LENGTH);

  if (!Array.isArray(value.keyPoints)) {
    throw new Error('keyPoints must be an array.');
  }

  if (value.keyPoints.length === 0) {
    throw new Error('keyPoints must not be empty.');
  }

  if (value.keyPoints.length > MAX_KEY_POINTS) {
    throw new Error(`keyPoints must contain at most ${MAX_KEY_POINTS} entries.`);
  }

  const keyPoints = value.keyPoints.map((entry, index) => readText(entry, `keyPoints[${index}]`, MAX_KEY_POINT_LENGTH));

  const result: PageSummary = {
    version: PAGE_UNDERSTANDING_SCHEMA_VERSION,
    snapshotId,
    summary,
    keyPoints,
  };

  if (Object.prototype.hasOwnProperty.call(value, 'sections')) {
    result.sections = validatePageSummarySections(value.sections);
  }

  return result;
}

function buildAllowedBlockIdSet(snapshot: PageContentSnapshot): Set<string> {
  return new Set(snapshot.blocks.map((block) => block.id));
}

function validateContentFindResult(value: unknown, snapshot: PageContentSnapshot): ContentFindResult {
  if (!isRecord(value)) {
    throw new Error('Content find result must be a JSON object.');
  }

  assertExactKeys(value, CONTENT_FIND_TOP_LEVEL_KEYS, 'Content find result');

  if (value.version !== PAGE_UNDERSTANDING_SCHEMA_VERSION) {
    throw new Error('Content find result version is invalid.');
  }

  const snapshotId = readSnapshotId(value.snapshotId, snapshot.snapshotId);

  if (!Array.isArray(value.matches)) {
    throw new Error('matches must be an array.');
  }

  if (value.matches.length > MAX_MATCHES) {
    throw new Error(`matches must contain at most ${MAX_MATCHES} entries.`);
  }

  const allowedBlockIds = buildAllowedBlockIdSet(snapshot);
  const seenBlockIds = new Set<string>();

  const matches = value.matches.map((entry, index): ContentMatch => {
    if (!isRecord(entry)) {
      throw new Error(`matches[${index}] must be an object.`);
    }

    assertExactKeys(entry, ['blockId', 'relevance', 'reason'], `matches[${index}]`);

    const blockId = readExactIdentifier(entry.blockId, `matches[${index}].blockId`);
    if (!allowedBlockIds.has(blockId)) {
      throw new Error(`matches[${index}].blockId is not present in the current snapshot.`);
    }

    if (seenBlockIds.has(blockId)) {
      throw new Error(`matches[${index}].blockId is duplicated.`);
    }
    seenBlockIds.add(blockId);

    return {
      blockId,
      relevance: readRelevance(entry.relevance),
      reason: readText(entry.reason, `matches[${index}].reason`, MAX_REASON_LENGTH),
    };
  });

  return {
    version: PAGE_UNDERSTANDING_SCHEMA_VERSION,
    snapshotId,
    matches,
  };
}

function validatePageAnswer(value: unknown, snapshot: PageContentSnapshot, allowedBlockIds?: ReadonlySet<string>): PageAnswer {
  if (!isRecord(value)) {
    throw new Error('Page answer must be a JSON object.');
  }

  const expectedKeys = Object.prototype.hasOwnProperty.call(value, 'status')
    ? [...PAGE_ANSWER_TOP_LEVEL_KEYS, 'status']
    : PAGE_ANSWER_TOP_LEVEL_KEYS;
  assertExactKeys(value, expectedKeys, 'Page answer');

  if (value.version !== PAGE_UNDERSTANDING_SCHEMA_VERSION) {
    throw new Error('Page answer version is invalid.');
  }

  const snapshotId = readSnapshotId(value.snapshotId, snapshot.snapshotId);
  const answer = readText(value.answer, 'answer', MAX_ANSWER_LENGTH);

  if (!Array.isArray(value.evidence)) {
    throw new Error('evidence must be an array.');
  }

  if (value.evidence.length > MAX_EVIDENCE_ITEMS) {
    throw new Error(`evidence must contain at most ${MAX_EVIDENCE_ITEMS} entries.`);
  }

  const allowedIds = allowedBlockIds ?? buildAllowedBlockIdSet(snapshot);
  const seenBlockIds = new Set<string>();

  const evidence = value.evidence.map((entry, index): PageAnswerEvidence => {
    if (!isRecord(entry)) {
      throw new Error(`evidence[${index}] must be an object.`);
    }

    assertExactKeys(entry, ['blockId', 'relevance', 'reason'], `evidence[${index}]`);

    const blockId = readExactIdentifier(entry.blockId, `evidence[${index}].blockId`);
    if (!allowedIds.has(blockId)) {
      throw new Error(`evidence[${index}].blockId is not present in the selected evidence.`);
    }

    if (!buildAllowedBlockIdSet(snapshot).has(blockId)) {
      throw new Error(`evidence[${index}].blockId is not present in the current snapshot.`);
    }

    if (seenBlockIds.has(blockId)) {
      throw new Error(`evidence[${index}].blockId is duplicated.`);
    }
    seenBlockIds.add(blockId);

    return {
      blockId,
      relevance: readRelevance(entry.relevance),
      reason: readText(entry.reason, `evidence[${index}].reason`, MAX_REASON_LENGTH),
    };
  });

  const result: PageAnswer = {
    version: PAGE_UNDERSTANDING_SCHEMA_VERSION,
    snapshotId,
    answer,
    evidence,
  };

  if (Object.prototype.hasOwnProperty.call(value, 'status')) {
    result.status = readPageAnswerStatus(value.status);
  }

  return result;
}

export function parsePageSummary(rawText: string, trustedSnapshotId: string): PageSummary {
  return validatePageSummary(JSON.parse(rawText), trustedSnapshotId);
}

export function parseContentFindResult(rawText: string, snapshot: PageContentSnapshot): ContentFindResult {
  return validateContentFindResult(JSON.parse(rawText), snapshot);
}

export function parsePageAnswer(
  rawText: string,
  snapshot: PageContentSnapshot,
  allowedBlockIds?: readonly string[],
): PageAnswer {
  const allowed = allowedBlockIds ? new Set(allowedBlockIds) : undefined;
  return validatePageAnswer(JSON.parse(rawText), snapshot, allowed);
}

export {
  validateContentFindResult,
  validatePageAnswer,
  validatePageSummary,
};
