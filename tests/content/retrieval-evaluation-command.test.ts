import { beforeEach, describe, expect, test, vi } from 'vitest';

let initializeShouldFail = false;

const embeddingProvider = {
  cacheKey: 'mock-embedding:v1',
  initialize: vi.fn(async () => {
    if (initializeShouldFail) {
      throw new Error('embedding initialization failed');
    }
  }),
  dispose: vi.fn(async () => undefined),
  getStatus: vi.fn(() => 'unavailable' as const),
  getStatusInfo: vi.fn(() => ({
    status: 'unavailable' as const,
    modelId: 'mock-embedding:v1',
  })),
  embed: vi.fn(async () => []),
  embedBatch: vi.fn(async () => []),
};

vi.mock('../../src/model/local-embedding-provider', () => ({
  getLocalEmbeddingProvider: vi.fn(() => embeddingProvider),
}));

import {
  parseRetrievalEvaluationArguments,
  runRetrievalEvaluationCommand,
} from '../../src/content/retrieval-evaluation-command';

describe('retrieval evaluation command', () => {
  beforeEach(() => {
    initializeShouldFail = false;
    vi.clearAllMocks();
  });

  test('parses arguments deterministically', () => {
    expect(parseRetrievalEvaluationArguments(['--json', '--verbose'])).toEqual({
      json: true,
      verbose: true,
      help: false,
    });
  });

  test('returns deterministic human-readable output with regression assertions', async () => {
    const first = await runRetrievalEvaluationCommand([], {} as NodeJS.ProcessEnv);
    const second = await runRetrievalEvaluationCommand([], {} as NodeJS.ProcessEnv);

    expect(first.output).toBe(second.output);
    expect(first.output).toContain('Regression Assertions');
    expect(first.output).toContain('RESULT: PASS');
    expect(first.output).toContain('semantic unavailable: true');
  });

  test('returns deterministic JSON output with regression assertions', async () => {
    const result = await runRetrievalEvaluationCommand(['--json'], {} as NodeJS.ProcessEnv);
    const parsed = JSON.parse(result.output) as {
      dataset: { id: string; cases: number };
      regressionAssertions: { baselineId: string; passed: boolean };
    };

    expect(parsed.dataset.id).toBe('content-retrieval-v1');
    expect(parsed.dataset.cases).toBe(10);
    expect(parsed.regressionAssertions.baselineId).toBe('content-retrieval-v1');
    expect(parsed.regressionAssertions.passed).toBe(true);
  });

  test('fails clearly when explicit embedding integration cannot initialize', async () => {
    initializeShouldFail = true;

    await expect(runRetrievalEvaluationCommand([], {
      RUN_EMBEDDING_INTEGRATION: '1',
    } as NodeJS.ProcessEnv)).rejects.toThrow(/embedding integration could not initialize/i);
  });
});
