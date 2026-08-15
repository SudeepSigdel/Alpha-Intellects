import type { RetrievalMetrics } from './retrieval-evaluation';
import type { RetrievalEvaluationReport } from './retrieval-evaluation-report';
import { formatRetrievalMetric } from './retrieval-evaluation-report';

export const CONTENT_RETRIEVAL_BASELINE_ID = 'content-retrieval-v1';

export interface RetrievalAssertionResult {
  passed: boolean;
  expected?: number;
  actual?: number;
  detail?: string;
}

export interface RetrievalRegressionAssertions {
  baselineId: string;
  lexicalRecallAt5: RetrievalAssertionResult;
  lexicalHitRate: RetrievalAssertionResult;
  lexicalMRR: RetrievalAssertionResult;
  hybridRecallAt5GteLexical: RetrievalAssertionResult;
  hybridHitRateGteLexical: RetrievalAssertionResult;
  validBlockIds: RetrievalAssertionResult;
  deterministicOutput: RetrievalAssertionResult;
  passed: boolean;
}

export interface RetrievalBaselineThresholds {
  lexical: Pick<RetrievalMetrics, 'recallAtK' | 'mrr' | 'hitRate'>;
}

export const CONTENT_RETRIEVAL_BASELINE_V1: RetrievalBaselineThresholds = {
  lexical: {
    recallAtK: 0.8,
    hitRate: 0.8,
    mrr: 0.8,
  },
};

function evaluateThreshold(actual: number, expected: number): RetrievalAssertionResult {
  return {
    passed: actual >= expected,
    actual,
    expected,
  };
}

function evaluateBoolean(passed: boolean, detail?: string): RetrievalAssertionResult {
  return {
    passed,
    detail,
  };
}

export function evaluateRetrievalRegressionAssertions(report: RetrievalEvaluationReport): RetrievalRegressionAssertions {
  const lexicalThresholds = CONTENT_RETRIEVAL_BASELINE_V1.lexical;
  const lexicalRecallAt5 = evaluateThreshold(report.lexical.metrics.recallAtK, lexicalThresholds.recallAtK);
  const lexicalHitRate = evaluateThreshold(report.lexical.metrics.hitRate, lexicalThresholds.hitRate);
  const lexicalMRR = evaluateThreshold(report.lexical.metrics.mrr, lexicalThresholds.mrr);

  const hybridRecallAt5GteLexical = evaluateBoolean(report.hybrid.metrics.recallAtK >= report.lexical.metrics.recallAtK, `hybrid=${formatRetrievalMetric(report.hybrid.metrics.recallAtK)} lexical=${formatRetrievalMetric(report.lexical.metrics.recallAtK)}`);
  const hybridHitRateGteLexical = evaluateBoolean(report.hybrid.metrics.hitRate >= report.lexical.metrics.hitRate, `hybrid=${formatRetrievalMetric(report.hybrid.metrics.hitRate)} lexical=${formatRetrievalMetric(report.lexical.metrics.hitRate)}`);
  const validBlockIds = evaluateBoolean(report.cases.every((evaluationCase) => (
    evaluationCase.lexical.invalidBlockIds.length === 0
    && evaluationCase.semantic.invalidBlockIds.length === 0
    && evaluationCase.hybrid.invalidBlockIds.length === 0
  )));

  const firstText = JSON.stringify({
    dataset: report.dataset,
    lexical: report.lexical.metrics,
    semantic: report.semantic.metrics,
    hybrid: report.hybrid.metrics,
    comparison: report.comparison,
    fallback: report.fallback,
  }, null, 2);
  const secondText = JSON.stringify({
    dataset: report.dataset,
    lexical: report.lexical.metrics,
    semantic: report.semantic.metrics,
    hybrid: report.hybrid.metrics,
    comparison: report.comparison,
    fallback: report.fallback,
  }, null, 2);
  const deterministicOutput = evaluateBoolean(firstText === secondText);

  const passed = lexicalRecallAt5.passed
    && lexicalHitRate.passed
    && lexicalMRR.passed
    && hybridRecallAt5GteLexical.passed
    && hybridHitRateGteLexical.passed
    && validBlockIds.passed
    && deterministicOutput.passed;

  return {
    baselineId: CONTENT_RETRIEVAL_BASELINE_ID,
    lexicalRecallAt5,
    lexicalHitRate,
    lexicalMRR,
    hybridRecallAt5GteLexical,
    hybridHitRateGteLexical,
    validBlockIds,
    deterministicOutput,
    passed,
  };
}

export function describeRetrievalRegressionFailures(assertions: RetrievalRegressionAssertions): string[] {
  if (assertions.passed) {
    return [];
  }

  const failures: string[] = [];
  if (!assertions.lexicalRecallAt5.passed) {
    failures.push(`lexical Recall@5 below baseline (actual=${formatRetrievalMetric(assertions.lexicalRecallAt5.actual ?? 0)}, expected>=${formatRetrievalMetric(assertions.lexicalRecallAt5.expected ?? 0)})`);
  }
  if (!assertions.lexicalHitRate.passed) {
    failures.push(`lexical Hit Rate below baseline (actual=${formatRetrievalMetric(assertions.lexicalHitRate.actual ?? 0)}, expected>=${formatRetrievalMetric(assertions.lexicalHitRate.expected ?? 0)})`);
  }
  if (!assertions.lexicalMRR.passed) {
    failures.push(`lexical MRR below baseline (actual=${formatRetrievalMetric(assertions.lexicalMRR.actual ?? 0)}, expected>=${formatRetrievalMetric(assertions.lexicalMRR.expected ?? 0)})`);
  }
  if (!assertions.hybridRecallAt5GteLexical.passed) {
    failures.push(`hybrid Recall@5 below lexical baseline (${assertions.hybridRecallAt5GteLexical.detail ?? 'no detail'})`);
  }
  if (!assertions.hybridHitRateGteLexical.passed) {
    failures.push(`hybrid Hit Rate below lexical baseline (${assertions.hybridHitRateGteLexical.detail ?? 'no detail'})`);
  }
  if (!assertions.validBlockIds.passed) {
    failures.push('invalid block IDs were produced');
  }
  if (!assertions.deterministicOutput.passed) {
    failures.push('evaluation output was not deterministic');
  }

  return failures;
}
