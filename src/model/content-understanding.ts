import type { PageContentSnapshot } from '../contracts/page-content-schema';
import type { ContentEvidence } from '../content/content-evidence-selector';
import {
  parseContentFindResult,
  parsePageAnswer,
  parsePageSummary,
  type PageAnswer,
  type ContentFindResult,
  type PageSummary,
} from '../contracts/page-understanding-schema';
import { ModelError } from './errors';
import { pageContentToContext } from './ContentContextAdapter';
import { buildRetrievedContentFindPrompt, buildContentFindPrompt } from './content-find-prompt';
import type { Model, ModelRequest } from './types';
import { buildSummaryPrompt } from './content-summary-prompt';
import { contentEvidenceToContext } from './ContentEvidenceAdapter';
import { buildPageAnswerPrompt } from './content-answer-prompt';

function assertNonEmptyQuery(query: string): string {
  const normalized = query.trim();
  if (normalized.length === 0) {
    throw new ModelError('INVALID_REQUEST', 'Query must be a non-empty string.');
  }

  return normalized;
}

function buildContentRequest(
  task: string,
  prompt: string,
  snapshot: PageContentSnapshot,
): ModelRequest {
  return {
    task,
    context: pageContentToContext(snapshot),
    prompt,
  };
}

export function buildSummaryModelRequest(snapshot: PageContentSnapshot): ModelRequest {
  return buildContentRequest(
    'Summarize the visible page content.',
    buildSummaryPrompt(snapshot),
    snapshot,
  );
}

export function buildContentFindModelRequest(query: string, snapshot: PageContentSnapshot): ModelRequest {
  const normalizedQuery = assertNonEmptyQuery(query);
  return buildContentRequest(
    `Find the page content relevant to: ${normalizedQuery}`,
    buildContentFindPrompt(normalizedQuery, snapshot),
    snapshot,
  );
}

export function buildRetrievedContentFindModelRequest(
  query: string,
  snapshot: PageContentSnapshot,
  evidence: readonly ContentEvidence[],
): ModelRequest {
  const normalizedQuery = assertNonEmptyQuery(query);
  return {
    task: `Find the page content relevant to: ${normalizedQuery}`,
    context: contentEvidenceToContext(normalizedQuery, snapshot, evidence),
    prompt: buildRetrievedContentFindPrompt(normalizedQuery, snapshot, evidence),
  };
}

export function buildPageAnswerModelRequest(
  query: string,
  snapshot: PageContentSnapshot,
  evidence: readonly ContentEvidence[],
): ModelRequest {
  const normalizedQuery = assertNonEmptyQuery(query);
  return {
    task: `Answer the page question: ${normalizedQuery}`,
    context: contentEvidenceToContext(normalizedQuery, snapshot, evidence),
    prompt: buildPageAnswerPrompt(normalizedQuery, snapshot, evidence),
  };
}

export async function generatePageSummary(
  model: Model,
  snapshot: PageContentSnapshot,
): Promise<PageSummary> {
  const response = await model.generate(buildSummaryModelRequest(snapshot));
  return parsePageSummary(response.text, snapshot.snapshotId);
}

export async function findContentMatches(
  model: Model,
  query: string,
  snapshot: PageContentSnapshot,
): Promise<ContentFindResult> {
  const response = await model.generate(buildContentFindModelRequest(query, snapshot));
  return parseContentFindResult(response.text, snapshot);
}

export async function generatePageAnswer(
  model: Model,
  query: string,
  snapshot: PageContentSnapshot,
  evidence: readonly ContentEvidence[],
): Promise<PageAnswer> {
  const response = await model.generate(buildPageAnswerModelRequest(query, snapshot, evidence));
  return parsePageAnswer(response.text, snapshot, evidence.flatMap((item) => item.blockIds));
}

export {
  buildContentFindPrompt,
  buildPageAnswerPrompt,
  buildRetrievedContentFindPrompt,
  buildSummaryPrompt,
  parseContentFindResult,
  parsePageAnswer,
  parsePageSummary,
};
