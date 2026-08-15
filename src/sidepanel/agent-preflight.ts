import type { ContentUnderstandingRunResult, ContentAnswerRunResult, ContentUnderstandingOperations } from './content-understanding-controller';
import type { PageSummary } from '../contracts/page-understanding-schema';
import type { AgentTaskRoute } from './task-routing';
import { routeAgentTask } from './task-routing';

export type AgentTaskPreflightStatus = 'browser' | 'content' | 'blocked';

export interface AgentTaskContentResult {
  task: 'SUMMARIZE' | 'FIND_CONTENT' | 'ANSWER_FROM_PAGE';
  query: string;
  result: PageSummary | ContentUnderstandingRunResult | ContentAnswerRunResult;
}

export interface AgentTaskPreflightResult {
  route: AgentTaskRoute;
  status: AgentTaskPreflightStatus;
  browserGoal: string;
  contentResult: AgentTaskContentResult | null;
  decisionResult: ContentAnswerRunResult | null;
  blockedReason: string | null;
  blockedCode: 'INSUFFICIENT_EVIDENCE' | 'NO_BROWSER_ACTION' | null;
}

export interface AgentTaskPreflightDependencies {
  contentOps: ContentUnderstandingOperations;
}

function decisionHasEnoughEvidence(decision: ContentAnswerRunResult): boolean {
  const answer = decision.result;
  if (answer.status === 'insufficient_evidence') {
    return false;
  }

  return answer.evidence.length > 0 || answer.answer.trim().length > 0;
}

function normalizeQuery(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function deriveConditionalDecisionQuery(goal: string): string | null {
  const normalized = goal.trim().replace(/[.!?]+$/, '');
  const match = normalized.match(/\b(?:if|when|once|after|unless)\b\s+(.+)$/i);
  if (!match) {
    return null;
  }

  const parts = match[1]
    .split(/\b(?:and then|then)\b|,\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);

  return parts.length >= 2 ? parts[0] : null;
}

function isAnswerContentResult(
  result: AgentTaskContentResult | null,
): result is AgentTaskContentResult & { task: 'ANSWER_FROM_PAGE'; result: ContentAnswerRunResult } {
  return result?.task === 'ANSWER_FROM_PAGE';
}

export async function prepareAgentTask(
  goal: string,
  deps: AgentTaskPreflightDependencies,
): Promise<AgentTaskPreflightResult> {
  const route = routeAgentTask(goal);
  let contentResult: AgentTaskContentResult | null = null;
  let decisionResult: ContentAnswerRunResult | null = null;
  let blockedReason: string | null = null;
  let blockedCode: AgentTaskPreflightResult['blockedCode'] = null;

  if (route.mode === 'BROWSER_ACTION') {
    return {
      route,
      status: 'browser',
      browserGoal: route.browserGoal,
      contentResult,
      decisionResult,
      blockedReason,
      blockedCode,
    };
  }

  if (route.retrievalTask === 'SUMMARIZE') {
    const summary = await deps.contentOps.summarize();
    contentResult = {
      task: 'SUMMARIZE',
      query: route.retrievalQuery,
      result: summary,
    };
  } else if (route.retrievalTask === 'FIND_CONTENT') {
    const found = await deps.contentOps.find(route.retrievalQuery);
    contentResult = {
      task: 'FIND_CONTENT',
      query: route.retrievalQuery,
      result: found,
    };
  } else if (route.retrievalTask === 'ANSWER_FROM_PAGE') {
    const answer = await deps.contentOps.answer(route.retrievalQuery);
    contentResult = {
      task: 'ANSWER_FROM_PAGE',
      query: route.retrievalQuery,
      result: answer,
    };
  }

  const decisionQuery = route.decisionQuery ?? deriveConditionalDecisionQuery(goal);
  if (decisionQuery) {
    if (isAnswerContentResult(contentResult) && normalizeQuery(contentResult.query) === normalizeQuery(decisionQuery)) {
      decisionResult = contentResult.result;
    } else {
      decisionResult = await deps.contentOps.answer(decisionQuery);
    }
    if (!decisionResult) {
      throw new Error('The page answer could not be resolved safely.');
    }
    if (!decisionHasEnoughEvidence(decisionResult)) {
      blockedReason = 'The page did not provide enough evidence to proceed safely.';
      blockedCode = 'INSUFFICIENT_EVIDENCE';
    }
  }

  const proceedWithBrowser = route.mode === 'MIXED'
    && blockedCode === null
    && route.browserGoal.trim().length > 0;

  if (route.mode === 'CONTENT_ONLY') {
    return {
      route,
      status: 'content',
      browserGoal: '',
      contentResult,
      decisionResult,
      blockedReason,
      blockedCode,
    };
  }

  if (!proceedWithBrowser) {
    return {
      route,
      status: 'blocked',
      browserGoal: route.browserGoal,
      contentResult,
      decisionResult,
      blockedReason: blockedReason ?? 'No safe browser action could be derived from the task.',
      blockedCode: blockedCode ?? 'NO_BROWSER_ACTION',
    };
  }

  return {
    route,
    status: 'browser',
    browserGoal: route.browserGoal,
    contentResult,
    decisionResult,
    blockedReason,
    blockedCode,
  };
}
