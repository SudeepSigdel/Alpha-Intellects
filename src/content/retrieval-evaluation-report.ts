import { evaluateContentRetrievalMethod, type ContentRetrievalEvaluationDataset, type ContentRetrievalEvaluationOptions, type ContentRetrievalEvaluationRetrievers, type ContentRetrievalMethodEvaluation, type RetrievalMetrics } from './retrieval-evaluation';
import type { RetrievalRegressionAssertions } from './retrieval-evaluation-baseline';
import type { ContentRetriever } from './content-retriever';

export type RetrievalMethodStatus = 'ready' | 'unavailable' | 'error';

export interface RetrievalMethodSummary {
  status: RetrievalMethodStatus;
  metrics: RetrievalMetrics;
  fallbackUsed: boolean;
}

export interface RetrievalComparison {
  hybridVsLexicalRecallAt5: number;
  hybridVsLexicalHitRate: number;
}

export interface RetrievalCaseMethodSummary {
  topBlockIds: readonly string[];
  invalidBlockIds: readonly string[];
  hit: boolean;
  firstRelevantRank: number | null;
}

export interface RetrievalCaseSummary {
  caseId: string;
  query: string;
  expectedBlockIds: readonly string[];
  lexical: RetrievalCaseMethodSummary;
  semantic: RetrievalCaseMethodSummary;
  hybrid: RetrievalCaseMethodSummary;
}

export interface RetrievalEvaluationReport {
  dataset: {
    id: string;
    cases: number;
  };
  lexical: RetrievalMethodSummary;
  semantic: RetrievalMethodSummary;
  hybrid: RetrievalMethodSummary;
  comparison: RetrievalComparison;
  fallback: {
    semanticUnavailable: boolean;
    lexicalFallback: boolean;
  };
  cases: readonly RetrievalCaseSummary[];
}

export interface RetrievalEvaluationJsonReport {
  dataset: {
    id: string;
    cases: number;
  };
  lexical: RetrievalMetricsJson;
  semantic:
    | ({ status: RetrievalMethodStatus } & RetrievalMetricsJson)
    | {
      status: RetrievalMethodStatus;
      fallbackUsed: boolean;
    };
  hybrid: RetrievalMetricsJson;
  comparison: RetrievalComparison;
  fallback: {
    semanticUnavailable: boolean;
    lexicalFallback: boolean;
  };
  regressionAssertions: RetrievalRegressionAssertions | null;
}

export interface RetrievalMetricsJson {
  recallAt5: number;
  precisionAt5: number;
  mrr: number;
  hitRate: number;
}

export interface RetrievalEvaluationReportOptions extends ContentRetrievalEvaluationOptions {
  includeCases?: boolean;
}

interface RetrievalDiagnosticsSource {
  getDiagnostics?: () => unknown;
  getStatusInfo?: () => unknown;
}

function readDiagnostics(retriever: ContentRetriever): Record<string, unknown> | null {
  const source = retriever as ContentRetriever & RetrievalDiagnosticsSource;
  if (typeof source.getDiagnostics !== 'function') {
    return null;
  }

  const diagnostics = source.getDiagnostics();
  return diagnostics && typeof diagnostics === 'object' ? diagnostics as Record<string, unknown> : null;
}

function readMethodStatus(retriever: ContentRetriever, fallback: RetrievalMethodStatus): RetrievalMethodStatus {
  const diagnostics = readDiagnostics(retriever);
  const status = diagnostics?.status;

  if (status === 'ready' || status === 'unavailable' || status === 'error') {
    return status;
  }

  if (status === 'loading') {
    return 'unavailable';
  }

  const statusSource = retriever as ContentRetriever & RetrievalDiagnosticsSource;
  if (typeof statusSource.getStatusInfo === 'function') {
    const statusInfo = statusSource.getStatusInfo();
    if (statusInfo && typeof statusInfo === 'object' && 'status' in statusInfo) {
      const providerStatus = (statusInfo as { status?: unknown }).status;
      if (providerStatus === 'ready' || providerStatus === 'unavailable' || providerStatus === 'error') {
        return providerStatus;
      }
      if (providerStatus === 'loading') {
        return 'unavailable';
      }
    }
  }

  return fallback;
}

function readFallbackUsed(retriever: ContentRetriever, fallback: boolean): boolean {
  const diagnostics = readDiagnostics(retriever);
  const value = diagnostics?.fallbackUsed;
  if (typeof value === 'boolean') {
    return value;
  }
  return fallback;
}

function readMode(retriever: ContentRetriever): string | null {
  const diagnostics = readDiagnostics(retriever);
  const mode = diagnostics?.mode;
  return typeof mode === 'string' ? mode : null;
}

function summariseMethod(
  method: ContentRetrievalMethodEvaluation,
  retriever: ContentRetriever,
  fallbackStatus: RetrievalMethodStatus,
  fallbackUsed: boolean,
): RetrievalMethodSummary {
  return {
    status: readMethodStatus(retriever, fallbackStatus),
    metrics: method.metrics,
    fallbackUsed: readFallbackUsed(retriever, fallbackUsed),
  };
}

export function formatRetrievalMetric(value: number): string {
  return value.toFixed(2);
}

function formatBlockIds(blockIds: readonly string[]): string {
  return blockIds.length > 0 ? blockIds.join(', ') : '[none]';
}

function formatCaseMethod(name: string, method: RetrievalCaseMethodSummary): string[] {
  return [
    `${name}:`,
    `  ${formatBlockIds(method.topBlockIds)}`,
    `  hit: ${method.hit ? 'yes' : 'no'}`,
    `  first relevant rank: ${method.firstRelevantRank ?? 'n/a'}`,
  ];
}

export async function buildRetrievalEvaluationReport(
  dataset: ContentRetrievalEvaluationDataset,
  retrievers: ContentRetrievalEvaluationRetrievers,
  options: RetrievalEvaluationReportOptions = {},
): Promise<RetrievalEvaluationReport> {
  const lexical = await evaluateContentRetrievalMethod(retrievers.lexical, dataset, options);
  const semantic = await evaluateContentRetrievalMethod(retrievers.semantic, dataset, options);
  const hybrid = await evaluateContentRetrievalMethod(retrievers.hybrid, dataset, options);

  const lexicalSummary = summariseMethod(lexical, retrievers.lexical, 'ready', false);
  const semanticStatus = readMethodStatus(retrievers.semantic, 'unavailable');
  const semanticFallbackUsed = semanticStatus !== 'ready';
  const semanticSummary = summariseMethod(semantic, retrievers.semantic, semanticStatus, semanticFallbackUsed);
  const hybridDiagnosticsFallback = readFallbackUsed(retrievers.hybrid, false) || readMode(retrievers.hybrid) === 'none';
  const hybridSummary = summariseMethod(hybrid, retrievers.hybrid, 'ready', hybridDiagnosticsFallback);

  return {
    dataset: {
      id: dataset.id,
      cases: dataset.cases.length,
    },
    lexical: lexicalSummary,
    semantic: semanticSummary,
    hybrid: hybridSummary,
    comparison: {
      hybridVsLexicalRecallAt5: hybridSummary.metrics.recallAtK - lexicalSummary.metrics.recallAtK,
      hybridVsLexicalHitRate: hybridSummary.metrics.hitRate - lexicalSummary.metrics.hitRate,
    },
    fallback: {
      semanticUnavailable: semanticSummary.status !== 'ready',
      lexicalFallback: hybridDiagnosticsFallback,
    },
    cases: lexical.cases.map((caseEvaluation, index) => {
      const semanticCase = semantic.cases[index] ?? caseEvaluation;
      const hybridCase = hybrid.cases[index] ?? caseEvaluation;
      return {
        caseId: caseEvaluation.caseId,
        query: caseEvaluation.query,
        expectedBlockIds: caseEvaluation.expectedBlockIds,
        lexical: {
          topBlockIds: caseEvaluation.predictedBlockIds,
          invalidBlockIds: caseEvaluation.invalidBlockIds,
          hit: caseEvaluation.hit,
          firstRelevantRank: caseEvaluation.firstRelevantRank,
        },
        semantic: {
          topBlockIds: semanticCase.predictedBlockIds,
          invalidBlockIds: semanticCase.invalidBlockIds,
          hit: semanticCase.hit,
          firstRelevantRank: semanticCase.firstRelevantRank,
        },
        hybrid: {
          topBlockIds: hybridCase.predictedBlockIds,
          invalidBlockIds: hybridCase.invalidBlockIds,
          hit: hybridCase.hit,
          firstRelevantRank: hybridCase.firstRelevantRank,
        },
      };
    }),
  };
}

export function assertRetrievalEvaluationReport(report: RetrievalEvaluationReport): void {
  for (const evaluationCase of report.cases) {
    const methods = [
      ['lexical', evaluationCase.lexical],
      ['semantic', evaluationCase.semantic],
      ['hybrid', evaluationCase.hybrid],
    ] as const;

    for (const [name, method] of methods) {
      if (method.invalidBlockIds.length > 0) {
        throw new Error(`Retrieval evaluation regression: ${evaluationCase.caseId} returned invalid block IDs for ${name}: ${method.invalidBlockIds.join(', ')}`);
      }
    }

    if (evaluationCase.expectedBlockIds.length > 0 && !evaluationCase.lexical.hit) {
      throw new Error(`Retrieval evaluation regression: lexical retrieval missed expected evidence for ${evaluationCase.caseId}.`);
    }
  }

  if (report.cases.length > 0) {
    if (report.hybrid.metrics.recallAtK < report.lexical.metrics.recallAtK) {
      throw new Error(`Retrieval evaluation regression: hybrid Recall@K regressed below lexical (${formatRetrievalMetric(report.hybrid.metrics.recallAtK)} < ${formatRetrievalMetric(report.lexical.metrics.recallAtK)}).`);
    }

    if (report.hybrid.metrics.hitRate < report.lexical.metrics.hitRate) {
      throw new Error(`Retrieval evaluation regression: hybrid Hit Rate regressed below lexical (${formatRetrievalMetric(report.hybrid.metrics.hitRate)} < ${formatRetrievalMetric(report.lexical.metrics.hitRate)}).`);
    }
  }
}

export function toRetrievalEvaluationJsonReport(
  report: RetrievalEvaluationReport,
  regressionAssertions: RetrievalRegressionAssertions | null = null,
): RetrievalEvaluationJsonReport {
  const toMetricsJson = (metrics: RetrievalMetrics): RetrievalMetricsJson => ({
    recallAt5: metrics.recallAtK,
    precisionAt5: metrics.precisionAtK,
    mrr: metrics.mrr,
    hitRate: metrics.hitRate,
  });

  return {
    dataset: {
      id: report.dataset.id,
      cases: report.dataset.cases,
    },
    lexical: toMetricsJson(report.lexical.metrics),
    semantic: report.semantic.status === 'ready'
      ? {
        status: report.semantic.status,
        ...toMetricsJson(report.semantic.metrics),
      }
      : {
        status: report.semantic.status,
        fallbackUsed: report.semantic.fallbackUsed,
      },
    hybrid: toMetricsJson(report.hybrid.metrics),
    comparison: report.comparison,
    fallback: report.fallback,
    regressionAssertions,
  };
}

export function serializeRetrievalEvaluationJsonReport(
  report: RetrievalEvaluationReport,
  regressionAssertions: RetrievalRegressionAssertions | null = null,
): string {
  return `${JSON.stringify(toRetrievalEvaluationJsonReport(report, regressionAssertions), null, 2)}\n`;
}

function formatAssertionLine(name: string, assertion: { passed: boolean; expected?: number; actual?: number; detail?: string }): string {
  const suffixParts = [
    assertion.expected !== undefined ? `expected=${formatRetrievalMetric(assertion.expected)}` : null,
    assertion.actual !== undefined ? `actual=${formatRetrievalMetric(assertion.actual)}` : null,
    assertion.detail ?? null,
  ].filter((part): part is string => part !== null);
  const suffix = suffixParts.length > 0 ? ` (${suffixParts.join(', ')})` : '';
  return `  ${name}: ${assertion.passed ? 'PASS' : 'FAIL'}${suffix}`;
}

export function formatRetrievalEvaluationReport(
  report: RetrievalEvaluationReport,
  regressionAssertions: RetrievalRegressionAssertions | null = null,
): string {
  const lines: string[] = [];

  lines.push('Retrieval Evaluation');
  lines.push('====================');
  lines.push('');
  lines.push('Dataset');
  lines.push(`  id: ${report.dataset.id}`);
  lines.push(`  cases: ${report.dataset.cases}`);
  lines.push('');
  lines.push('LEXICAL');
  lines.push(`  Recall@5:   ${formatRetrievalMetric(report.lexical.metrics.recallAtK)}`);
  lines.push(`  Precision@5: ${formatRetrievalMetric(report.lexical.metrics.precisionAtK)}`);
  lines.push(`  MRR:        ${formatRetrievalMetric(report.lexical.metrics.mrr)}`);
  lines.push(`  Hit Rate:   ${formatRetrievalMetric(report.lexical.metrics.hitRate)}`);
  lines.push('');
  lines.push('SEMANTIC');
  lines.push(`  status: ${report.semantic.status}`);
  if (report.semantic.status === 'ready') {
    lines.push(`  Recall@5:   ${formatRetrievalMetric(report.semantic.metrics.recallAtK)}`);
    lines.push(`  Precision@5: ${formatRetrievalMetric(report.semantic.metrics.precisionAtK)}`);
    lines.push(`  MRR:        ${formatRetrievalMetric(report.semantic.metrics.mrr)}`);
    lines.push(`  Hit Rate:   ${formatRetrievalMetric(report.semantic.metrics.hitRate)}`);
  } else {
    lines.push(`  fallback used: ${report.semantic.fallbackUsed ? 'yes' : 'no'}`);
  }
  lines.push('');
  lines.push('HYBRID');
  lines.push(`  Recall@5:   ${formatRetrievalMetric(report.hybrid.metrics.recallAtK)}`);
  lines.push(`  Precision@5: ${formatRetrievalMetric(report.hybrid.metrics.precisionAtK)}`);
  lines.push(`  MRR:        ${formatRetrievalMetric(report.hybrid.metrics.mrr)}`);
  lines.push(`  Hit Rate:   ${formatRetrievalMetric(report.hybrid.metrics.hitRate)}`);
  lines.push('');
  lines.push('Comparison');
  lines.push(`  Hybrid vs lexical Recall@5: ${report.comparison.hybridVsLexicalRecallAt5 >= 0 ? '+' : ''}${formatRetrievalMetric(report.comparison.hybridVsLexicalRecallAt5)}`);
  lines.push(`  Hybrid vs lexical Hit Rate: ${report.comparison.hybridVsLexicalHitRate >= 0 ? '+' : ''}${formatRetrievalMetric(report.comparison.hybridVsLexicalHitRate)}`);
  lines.push('');
  lines.push('Fallback');
  lines.push(`  semantic unavailable: ${report.fallback.semanticUnavailable ? 'true' : 'false'}`);
  lines.push(`  lexical fallback: ${report.fallback.lexicalFallback ? 'true' : 'false'}`);
  if (regressionAssertions) {
    lines.push('');
    lines.push('Regression Assertions');
    lines.push(`  baseline: ${regressionAssertions.baselineId}`);
    lines.push(formatAssertionLine('lexical Recall@5 >= baseline', regressionAssertions.lexicalRecallAt5));
    lines.push(formatAssertionLine('lexical Hit Rate >= baseline', regressionAssertions.lexicalHitRate));
    lines.push(formatAssertionLine('lexical MRR >= baseline', regressionAssertions.lexicalMRR));
    lines.push(formatAssertionLine('hybrid Recall@5 >= lexical', regressionAssertions.hybridRecallAt5GteLexical));
    lines.push(formatAssertionLine('hybrid Hit Rate >= lexical', regressionAssertions.hybridHitRateGteLexical));
    lines.push(formatAssertionLine('valid block IDs', regressionAssertions.validBlockIds));
    lines.push(formatAssertionLine('deterministic output', regressionAssertions.deterministicOutput));
    lines.push('');
    lines.push(`RESULT: ${regressionAssertions.passed ? 'PASS' : 'FAIL'}`);
  }

  return `${lines.join('\n')}\n`;
}

export function formatRetrievalEvaluationCase(reportCase: RetrievalCaseSummary): string {
  const lines: string[] = [];

  lines.push(`Case: ${reportCase.caseId}`);
  lines.push(`Query: "${reportCase.query}"`);
  lines.push('');
  lines.push('Expected:');
  lines.push(`  ${formatBlockIds(reportCase.expectedBlockIds)}`);
  lines.push('');
  lines.push(...formatCaseMethod('Lexical', reportCase.lexical));
  lines.push('');
  lines.push(...formatCaseMethod('Semantic', reportCase.semantic));
  lines.push('');
  lines.push(...formatCaseMethod('Hybrid', reportCase.hybrid));

  return `${lines.join('\n')}\n`;
}
