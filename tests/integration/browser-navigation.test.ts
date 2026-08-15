import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { AttributeTargetResolver, BrowserController, BrowserManager, InteractiveDOMExtractor, PageContentExtractor } from '../../src/browser';
import type { PageContentSnapshot } from '../../src/contracts/page-content-schema';
import { ContentUnderstandingService } from '../../src/model/ContentUnderstandingService';
import type { Model, ModelRequest, ModelResponse } from '../../src/model/types';
import { createActionProposal } from '../../src/model/action-contract';
import { executeProposalSafely } from '../../src/slm/execution';
import { inferPlannedAction } from '../../src/slm/inference';
import { createDeterministicExecutionPlan } from '../../src/slm/planner';
import { prepareAgentTask } from '../../src/sidepanel/agent-preflight';
import type { ExtensionController } from '../../src/sidepanel/ExtensionController';
import type { ContentUnderstandingOperations, ContentUnderstandingRunResult } from '../../src/sidepanel/content-understanding-controller';
import { routeAgentTask } from '../../src/sidepanel/task-routing';
import { startStaticServer, type StaticServerHandle } from '../helpers/static-server';

const repoRoot = resolve(process.cwd());

let server: StaticServerHandle;
let browserManager: BrowserManager;
let browserController: BrowserController;
let interactiveExtractor: InteractiveDOMExtractor;
let contentExtractor: PageContentExtractor;
let homeUrl: string;
let pricingUrl: string;
let refundsUrl: string;

beforeAll(async () => {
  server = await startStaticServer(repoRoot);
  browserManager = new BrowserManager({
    headless: true,
    reusePage: true,
  });
  browserController = new BrowserController(browserManager, new AttributeTargetResolver());
  interactiveExtractor = new InteractiveDOMExtractor();
  contentExtractor = new PageContentExtractor();
  await browserManager.launch();
  homeUrl = `${server.url}/test-pages/agent-home.html`;
  pricingUrl = `${server.url}/test-pages/agent-pricing.html`;
  refundsUrl = `${server.url}/test-pages/agent-refunds.html`;
});

beforeEach(async () => {
  const navigation = await browserController.navigate(homeUrl);
  expect(navigation.success).toBe(true);
});

afterAll(async () => {
  await browserManager.close();
  await server.close();
});

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function keywordsFromTask(task: string): string[] {
  return normalize(task)
    .replace(/^find the page content relevant to:\s*/i, '')
    .replace(/^answer the page question:\s*/i, '')
    .split(/\s+/)
    .filter((token) => token.length > 2)
    .slice(0, 5);
}

function pickMatchingBlocks(snapshot: PageContentSnapshot, task: string): PageContentSnapshot['blocks'] {
  const keywords = keywordsFromTask(task);
  const matches = snapshot.blocks.filter((block) => {
    const text = normalize(block.text);
    return keywords.some((keyword) => text.includes(keyword));
  });

  return matches.length > 0 ? matches : snapshot.blocks.slice(0, 1);
}

function parseContextBlocks(context: string | undefined): Array<{ id: string; text: string }> {
  if (!context) {
    return [];
  }

  const lines = context.split('\n');
  const blocks: Array<{ id: string; text: string }> = [];
  for (let index = 0; index < lines.length; index += 1) {
    const header = lines[index];
    const match = header.match(/^\[([^\]]+)\]\s+[A-Z]/);
    if (!match) {
      continue;
    }

    const text = lines[index + 1] ?? '';
    blocks.push({
      id: match[1],
      text,
    });
  }

  return blocks;
}

function createLiveContentModel(getSnapshot: () => PageContentSnapshot | null): Model {
  return {
    async initialize(): Promise<void> {},
    async dispose(): Promise<void> {},
    async generate(request: ModelRequest): Promise<ModelResponse> {
      const snapshot = getSnapshot();
      if (!snapshot) {
        throw new Error('No live content snapshot is available.');
      }

      const task = normalize(request.task);
      if (task.startsWith('summarize the visible page content')) {
        return {
          text: JSON.stringify({
            version: 1,
            snapshotId: snapshot.snapshotId,
            summary: `${snapshot.title} describes pricing, refund policy, and account controls.`,
            keyPoints: [
              'The site exposes pricing, refund, and settings pages.',
              'The refund policy allows requests within 30 days.',
            ],
          }),
        };
      }

      if (task.startsWith('find the page content relevant to:')) {
        const evidenceBlocks = parseContextBlocks(request.context);
        const selectedBlocks = evidenceBlocks.length > 0
          ? evidenceBlocks.filter((block) => {
              const text = normalize(block.text);
              return keywordsFromTask(request.task).some((keyword) => text.includes(keyword));
            })
          : pickMatchingBlocks(snapshot, request.task).map((block) => ({ id: block.id, text: block.text }));
        const matches = (selectedBlocks.length > 0 ? selectedBlocks : evidenceBlocks.slice(0, 1)).map((block, index) => ({
          blockId: block.id,
          relevance: index === 0 ? 'high' : 'medium',
          reason: `This block mentions ${keywordsFromTask(request.task)[0] ?? 'the requested topic'}.`,
        }));

        return {
          text: JSON.stringify({
            version: 1,
            snapshotId: snapshot.snapshotId,
            matches,
          }),
        };
      }

      if (task.startsWith('answer the page question:')) {
        const evidenceBlocks = parseContextBlocks(request.context);
        const matches = (evidenceBlocks.length > 0
          ? evidenceBlocks.filter((block) => {
              const text = normalize(block.text);
              return keywordsFromTask(request.task).some((keyword) => text.includes(keyword));
            })
          : pickMatchingBlocks(snapshot, request.task).map((block) => ({ id: block.id, text: block.text })))
          .slice(0, 3);
        const answer = /refund/i.test(request.task)
          ? 'Refunds are available within 30 days of purchase.'
          : 'The page contains the requested information.';

        return {
          text: JSON.stringify({
            version: 1,
            snapshotId: snapshot.snapshotId,
            answer,
            evidence: matches.map((block, index) => ({
              blockId: block.id,
              relevance: index === 0 ? 'high' : 'medium',
              reason: `This block supports the answer about ${keywordsFromTask(request.task)[0] ?? 'the requested topic'}.`,
            })),
          }),
        };
      }

      return {
        text: JSON.stringify({
          version: 1,
          snapshotId: snapshot.snapshotId,
          summary: `${snapshot.title} contains structured page content.`,
          keyPoints: ['No specialized handler matched the requested content task.'],
        }),
      };
    },
  };
}

function createBrowserAdapter() {
  return {
    async extractDOMSnapshot() {
      const page = await browserManager.getPage();
      return interactiveExtractor.extract(page);
    },
    async click(target: string) {
      const page = await browserManager.getPage();
      await page.locator(`[data-browser-interactive-id="${target}"]`).first().click();
      return { success: true, action: 'CLICK', target };
    },
    async type(target: string, value: string) {
      const page = await browserManager.getPage();
      await page.locator(`[data-browser-interactive-id="${target}"]`).first().fill(value);
      return { success: true, action: 'TYPE', target, value };
    },
    async select(target: string, value: string) {
      const page = await browserManager.getPage();
      const locator = page.locator(`[data-browser-interactive-id="${target}"]`).first();
      await locator.selectOption({ label: value }).catch(async () => {
        await locator.selectOption({ value });
      });
      return { success: true, action: 'SELECT', target, value };
    },
    async scroll(value: string | number) {
      const page = await browserManager.getPage();
      const deltaY = typeof value === 'number' ? value : Number(value);
      await page.evaluate((scrollValue) => {
        window.scrollBy(0, scrollValue);
      }, Number.isFinite(deltaY) ? Math.trunc(deltaY) : 0);
      return { success: true, action: 'SCROLL', value: String(value) };
    },
    async navigateAndWait(value: string) {
      return browserController.navigate(value);
    },
  };
}

test('runs a mixed-content navigation task through content preflight, guarded action execution, and re-observation', async () => {
  const goal = 'Find the refund policy and open the page that contains it.';
  const route = routeAgentTask(goal);
  expect(route.mode).toBe('MIXED');

  let latestContentSnapshot: PageContentSnapshot | null = null;
  let cachedContentSnapshot: { url: string; snapshot: PageContentSnapshot } | null = null;
  const contentModel = createLiveContentModel(() => latestContentSnapshot);
  const contentService = new ContentUnderstandingService(
    contentModel,
    async () => {
      const page = await browserManager.getPage();
      const url = page.url();
      if (cachedContentSnapshot?.url === url) {
        latestContentSnapshot = cachedContentSnapshot.snapshot;
        return cachedContentSnapshot.snapshot;
      }

      latestContentSnapshot = await contentExtractor.extract(page);
      cachedContentSnapshot = { url, snapshot: latestContentSnapshot };
      return latestContentSnapshot;
    },
    {
      highlightContentBlocks: async (blockIds, snapshotId) => ({
        snapshotId,
        orderedBlockIds: [...blockIds],
        highlightedBlockIds: [...blockIds],
        missingBlockIds: [],
        scrolledBlockId: blockIds[0],
      }),
    },
  );

  const contentOps: ContentUnderstandingOperations = {
    prepareRetrieval: async () => undefined,
    getRetrievalStatus: () => ({
      providerStatus: contentService.getEmbeddingStatus(),
      mode: 'hybrid',
      message: 'Semantic search active',
    }),
    summarize: async () => contentService.summarize(),
    find: async (query: string) => {
      const result = await contentService.findContent(query);
      const highlight = await contentService.highlightContentFindResult(result);
      return {
        result,
        highlight,
        retrievalMode: contentService.getRetrievalDiagnostics().find?.mode ?? 'none',
      };
    },
    answer: async (query: string) => {
      const result = await contentService.answerQuestion(query);
      const highlight = await contentService.highlightPageAnswer(result);
      return {
        result,
        highlight,
        retrievalMode: contentService.getRetrievalDiagnostics().answer?.mode ?? 'none',
      };
    },
    highlight: async (blockIds: readonly string[], snapshotId: string) => contentService.highlightContentBlockIds(blockIds, snapshotId),
  };

  const preflight = await prepareAgentTask(goal, { contentOps });
  expect(preflight.status).toBe('browser');
  expect(preflight.contentResult?.task).toBe('FIND_CONTENT');
  expect(preflight.contentResult).not.toBeNull();

  const page = await browserManager.getPage();
  const initialSnapshot = await interactiveExtractor.extract(page);
  const plan = createDeterministicExecutionPlan(preflight.browserGoal, initialSnapshot, 'mixed-navigation-request');
  const model: Model = {
    async initialize(): Promise<void> {},
    async dispose(): Promise<void> {},
    async generate(request: ModelRequest): Promise<ModelResponse> {
      const target = request.snapshot?.elements.find((element) => {
        const label = normalize([element.text, element.label, element.ariaLabel, element.title].filter(Boolean).join(' '));
        return element.tag === 'a'
          && (label.includes('refund policy') || label.includes('open refund policy') || label.includes('open the page that contains it'));
      });

      if (!target) {
        throw new Error('No refund-policy navigation target was found.');
      }

      return {
        text: JSON.stringify({
          type: 'CLICK',
          targetId: target.id,
        }),
      };
    },
  };

  const inference = await inferPlannedAction(plan, { model });
  expect(inference.proposal.type).toBe('CLICK');

  const executionEvents: string[] = [];
  const execution = await executeProposalSafely(
    inference.proposal,
    plan,
    createBrowserAdapter() as unknown as ExtensionController,
    {
      onEvent: (event) => executionEvents.push(event.stage),
    },
  );

  expect(execution.allowed).toBe(true);
  expect(executionEvents).toEqual([
    'ACTION_VALIDATED',
    'AUTHORIZATION_ALLOWED',
    'EXECUTION_STARTED',
    'EXECUTION_SUCCEEDED',
  ]);

  const refreshedInteractiveSnapshot = await interactiveExtractor.extract(await browserManager.getPage());
  expect(refreshedInteractiveSnapshot.title).toBe('Refund Policy');
  expect(refreshedInteractiveSnapshot.url).toBe(refundsUrl);

  const refreshedContentSnapshot = await contentExtractor.extract(await browserManager.getPage());
  expect(refreshedContentSnapshot.title).toBe('Refund Policy');
  expect(refreshedContentSnapshot.url).toBe(refundsUrl);

  const preflightFindResult = preflight.contentResult?.result as ContentUnderstandingRunResult | undefined;
  expect(preflightFindResult?.result).toBeDefined();
  await expect(contentService.highlightContentFindResult(preflightFindResult!.result)).rejects.toMatchObject({
    code: 'STALE_SNAPSHOT',
  });
});

test('rejects a stale proposal when the page changes after planning but before authorization', async () => {
  const page = await browserManager.getPage();
  const snapshot = await interactiveExtractor.extract(page);
  const plan = createDeterministicExecutionPlan('Click the pricing link.', snapshot, 'stale-navigation-request');
  const proposal = createActionProposal(
    { type: 'CLICK', targetId: 'pricing-link' },
    plan.request.requestId,
    snapshot.snapshotId,
  );

  const controller = createBrowserAdapter();
  const navigation = await browserController.navigate(pricingUrl);
  expect(navigation.success).toBe(true);

  const result = await executeProposalSafely(proposal, plan, controller as unknown as ExtensionController);

  expect(result.allowed).toBe(false);
  expect(result.reasonCode).toBe('STALE_SNAPSHOT');
});
