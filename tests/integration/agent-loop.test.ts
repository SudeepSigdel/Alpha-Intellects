import { describe, expect, it, vi } from 'vitest';

import type { DOMSnapshot } from '../../src/contracts/dom-schema';
import { createActionProposal } from '../../src/model/action-contract';
import { createDeterministicExecutionPlan } from '../../src/slm/planner';
import { executeProposalSafely } from '../../src/slm/execution';
import { prepareAgentTask } from '../../src/sidepanel/agent-preflight';
import type { ContentAnswerRunResult, ContentUnderstandingOperations, ContentUnderstandingRunResult } from '../../src/sidepanel/content-understanding-controller';
import type { ExtensionController } from '../../src/sidepanel/ExtensionController';
import type { PageSummary } from '../../src/contracts/page-understanding-schema';

function createContentOps(): ContentUnderstandingOperations {
  return {
    prepareRetrieval: vi.fn(async () => undefined),
    getRetrievalStatus: vi.fn(() => ({
      providerStatus: { status: 'ready' as const, modelId: 'local-test-model' },
      mode: 'hybrid' as const,
      message: 'Semantic search active',
    })),
    summarize: vi.fn(async (): Promise<PageSummary> => ({
      version: 1,
      snapshotId: 'content-snapshot',
      summary: 'The page describes the refund policy.',
      keyPoints: ['Refunds are allowed within 30 days.'],
    })),
    find: vi.fn(async (): Promise<ContentUnderstandingRunResult> => ({
      result: {
        version: 1,
        snapshotId: 'content-snapshot',
        matches: [
          {
            blockId: 'policy-1',
            relevance: 'high' as const,
            reason: 'This block states the refund period directly.',
          },
        ],
      },
      highlight: {
        snapshotId: 'content-snapshot',
        orderedBlockIds: ['policy-1'],
        highlightedBlockIds: ['policy-1'],
        missingBlockIds: [],
        scrolledBlockId: 'policy-1',
      },
      retrievalMode: 'hybrid' as const,
    })),
    answer: vi.fn(async (): Promise<ContentAnswerRunResult> => ({
      result: {
        version: 1,
        snapshotId: 'content-snapshot',
        answer: 'Yes. Refunds are available within 30 days.',
        evidence: [
          {
            blockId: 'policy-1',
            relevance: 'high' as const,
            reason: 'This block directly states the refund window.',
          },
        ],
      },
      highlight: {
        snapshotId: 'content-snapshot',
        orderedBlockIds: ['policy-1'],
        highlightedBlockIds: ['policy-1'],
        missingBlockIds: [],
        scrolledBlockId: 'policy-1',
      },
      retrievalMode: 'hybrid' as const,
    })),
    highlight: vi.fn(async () => ({
      snapshotId: 'content-snapshot',
      orderedBlockIds: ['policy-1'],
      highlightedBlockIds: ['policy-1'],
      missingBlockIds: [],
      scrolledBlockId: 'policy-1',
    })),
  };
}

function createControllerMock() {
  return {
    extractDOMSnapshot: vi.fn(async () => interactiveSnapshot),
    click: vi.fn(async () => ({ success: true, action: 'CLICK', target: 'refund-form' })),
    type: vi.fn(async () => ({ success: true, action: 'TYPE', target: 'password', value: 'secret' })),
    select: vi.fn(async () => ({ success: true, action: 'SELECT', target: 'country', value: 'NP' })),
    scroll: vi.fn(async () => ({ success: true, action: 'SCROLL', value: '500' })),
    navigate: vi.fn(async () => ({ success: true, action: 'NAVIGATE', value: 'https://example.test/refund' })),
  } as unknown as ExtensionController;
}

const interactiveSnapshot: DOMSnapshot = {
  snapshotId: 'dom-1',
  url: 'https://example.test/account',
  title: 'Refund Policy',
  elements: [
    { id: 'refund-form', tag: 'button', role: 'button', text: 'Open refund form' },
    { id: 'password', tag: 'input', role: 'textbox', type: 'password', label: 'Password' },
  ],
};

describe('agent loop integration', () => {
  it('summarizes a page without invoking browser actions', async () => {
    const contentOps = createContentOps();
    const preflight = await prepareAgentTask('Summarize this page.', { contentOps });

    expect(preflight.status).toBe('content');
    expect(preflight.contentResult?.task).toBe('SUMMARIZE');
    expect(contentOps.summarize).toHaveBeenCalledTimes(1);
    expect(contentOps.find).not.toHaveBeenCalled();
    expect(contentOps.answer).not.toHaveBeenCalled();
  });

  it('routes a browser-only task straight to the DOM pipeline', async () => {
    const contentOps = createContentOps();
    const preflight = await prepareAgentTask('Click the settings button.', { contentOps });

    expect(preflight.status).toBe('browser');
    expect(preflight.browserGoal).toContain('Click the settings button');
    expect(contentOps.summarize).not.toHaveBeenCalled();
    expect(contentOps.find).not.toHaveBeenCalled();
    expect(contentOps.answer).not.toHaveBeenCalled();

    const plan = createDeterministicExecutionPlan(preflight.browserGoal, interactiveSnapshot, 'browser-request-1');
    const controller = createControllerMock();
    const proposal = createActionProposal(
      { type: 'CLICK', targetId: 'refund-form' },
      plan.request.requestId,
      interactiveSnapshot.snapshotId,
    );

    const result = await executeProposalSafely(proposal, plan, controller);

    expect(result.allowed).toBe(true);
    expect(controller.click).toHaveBeenCalledWith('refund-form');
  });

  it('returns a grounded answer with evidence for page questions', async () => {
    const contentOps = createContentOps();
    const preflight = await prepareAgentTask('What is the cancellation period?', { contentOps });

    expect(preflight.status).toBe('content');
    expect(preflight.contentResult?.task).toBe('ANSWER_FROM_PAGE');
    if (preflight.contentResult?.task === 'ANSWER_FROM_PAGE') {
      const answerResult = preflight.contentResult.result as ContentAnswerRunResult;
      expect(answerResult.result.evidence.length).toBeGreaterThan(0);
      expect(answerResult.highlight.highlightedBlockIds.length).toBeGreaterThan(0);
    } else {
      throw new Error('Expected a page answer result.');
    }
    expect(contentOps.answer).toHaveBeenCalledTimes(1);
    expect(contentOps.highlight).not.toHaveBeenCalled();
  });

  it('routes a mixed task through content evidence and then a guarded browser action', async () => {
    const contentOps = createContentOps();
    const preflight = await prepareAgentTask(
      'Find the refund policy. If refunds are allowed within 30 days, open the refund form.',
      { contentOps },
    );

    expect(preflight.status).toBe('browser');
    expect(preflight.decisionResult?.result.status).toBeUndefined();
    expect(preflight.contentResult?.task).toBe('FIND_CONTENT');
    expect(preflight.browserGoal).toContain('open the refund form');

    const plan = createDeterministicExecutionPlan(preflight.browserGoal, interactiveSnapshot, 'loop-request-1');
    const controller = createControllerMock();

    const allowedProposal = createActionProposal(
      { type: 'CLICK', targetId: 'refund-form' },
      plan.request.requestId,
      interactiveSnapshot.snapshotId,
    );
    const allowed = await executeProposalSafely(allowedProposal, plan, controller);

    expect(allowed.allowed).toBe(true);
    expect(controller.click).toHaveBeenCalledWith('refund-form');

    const blockedProposal = createActionProposal(
      { type: 'TYPE', targetId: 'password', value: 'secret' },
      plan.request.requestId,
      interactiveSnapshot.snapshotId,
    );
    const blocked = await executeProposalSafely(blockedProposal, plan, controller);

    expect(blocked.allowed).toBe(false);
    expect(controller.type).not.toHaveBeenCalledWith('password', 'secret');
  });

  it('rejects a mixed-task proposal when the live DOM changed before execution', async () => {
    const contentOps = createContentOps();
    const preflight = await prepareAgentTask(
      'Find the refund policy. If refunds are allowed within 30 days, open the refund form.',
      { contentOps },
    );

    expect(preflight.status).toBe('browser');

    const changedSnapshot: DOMSnapshot = {
      ...interactiveSnapshot,
      title: 'Changed Refund Policy',
      elements: [
        { id: 'refund-form', tag: 'button', role: 'button', text: 'Open refund form' },
        { id: 'replacement', tag: 'button', role: 'button', text: 'Replacement control' },
      ],
    };

    const controller = {
      ...createControllerMock(),
      extractDOMSnapshot: vi.fn(async () => changedSnapshot),
    } as unknown as ExtensionController;
    const plan = createDeterministicExecutionPlan('Submit the form.', interactiveSnapshot, 'loop-request-stale');
    const proposal = createActionProposal(
      { type: 'CLICK', targetId: 'refund-form' },
      plan.request.requestId,
      interactiveSnapshot.snapshotId,
    );

    const result = await executeProposalSafely(proposal, plan, controller);

    expect(result.allowed).toBe(false);
    expect(result.reasonCode).toBe('STALE_SNAPSHOT');
    expect(controller.click).not.toHaveBeenCalled();
  });
});
