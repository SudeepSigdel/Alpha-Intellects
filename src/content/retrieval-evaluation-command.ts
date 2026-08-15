import { defaultContentRetriever } from './lexical-content-retriever';
import { EmbeddingContentRetriever } from './embedding-content-retriever';
import { HybridContentRetriever } from './hybrid-content-retriever';
import { contentRetrievalEvaluationDataset } from './retrieval-evaluation-fixture';
import {
  assertRetrievalEvaluationReport,
  buildRetrievalEvaluationReport,
  formatRetrievalEvaluationCase,
  formatRetrievalEvaluationReport,
  serializeRetrievalEvaluationJsonReport,
} from './retrieval-evaluation-report';
import { describeRetrievalRegressionFailures, evaluateRetrievalRegressionAssertions } from './retrieval-evaluation-baseline';
import { getLocalEmbeddingProvider } from '../model/local-embedding-provider';

export interface RetrievalEvaluationCommandArguments {
  json: boolean;
  verbose: boolean;
  help: boolean;
}

export interface RetrievalEvaluationCommandRunResult {
  arguments: RetrievalEvaluationCommandArguments;
  output: string;
}

const HELP = `
Retrieval evaluation command

Usage:
  npm run evaluate:retrieval
  npm run evaluate:retrieval -- --json
  npm run evaluate:retrieval -- --verbose

Options:
  --json      Print the machine-readable report
  --verbose   Print per-case diagnostics
  -h, --help  Show this help

Environment:
  RUN_EMBEDDING_INTEGRATION=1  Require the real local embedding runtime
`;

function parseBooleanFlag(args: readonly string[], flag: string): boolean {
  return args.includes(flag);
}

export function parseRetrievalEvaluationArguments(args: readonly string[]): RetrievalEvaluationCommandArguments {
  for (const argument of args) {
    if (argument.startsWith('-') && argument !== '--json' && argument !== '--verbose' && argument !== '-h' && argument !== '--help') {
      throw new Error(`Unknown option: ${argument}`);
    }
  }

  return {
    json: parseBooleanFlag(args, '--json'),
    verbose: parseBooleanFlag(args, '--verbose'),
    help: parseBooleanFlag(args, '-h') || parseBooleanFlag(args, '--help'),
  };
}

async function prepareEmbeddingProvider(env: NodeJS.ProcessEnv): Promise<void> {
  const provider = getLocalEmbeddingProvider();
  if (env.RUN_EMBEDDING_INTEGRATION === '1') {
    try {
      await provider.initialize();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Requested embedding integration could not initialize: ${message}`, { cause: error });
    }

    const state = provider.getStatusInfo();
    if (state.status !== 'ready') {
      throw new Error(`Requested embedding integration could not initialize (status: ${state.status}).${state.error ? ` ${state.error}` : ''}`);
    }
  }
}

export async function runRetrievalEvaluationCommand(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<RetrievalEvaluationCommandRunResult> {
  const parsed = parseRetrievalEvaluationArguments(args);
  if (parsed.help) {
    return {
      arguments: parsed,
      output: HELP.trim(),
    };
  }

  await prepareEmbeddingProvider(env);

  const semanticRetriever = new EmbeddingContentRetriever(getLocalEmbeddingProvider());
  const hybridRetriever = new HybridContentRetriever(defaultContentRetriever, semanticRetriever, {
    lexicalWeight: 0.7,
    semanticWeight: 0.3,
    maxCandidates: 5,
  });

  const report = await buildRetrievalEvaluationReport(
    contentRetrievalEvaluationDataset,
    {
      lexical: defaultContentRetriever,
      semantic: semanticRetriever,
      hybrid: hybridRetriever,
    },
    {
      k: 5,
    },
  );

  assertRetrievalEvaluationReport(report);
  const regressionAssertions = evaluateRetrievalRegressionAssertions(report);
  if (!regressionAssertions.passed) {
    throw new Error(`Retrieval regression assertions failed: ${describeRetrievalRegressionFailures(regressionAssertions).join('; ')}.`);
  }

  const output = parsed.json
    ? serializeRetrievalEvaluationJsonReport(report, regressionAssertions)
    : `${formatRetrievalEvaluationReport(report, regressionAssertions)}${parsed.verbose
      ? `\n${report.cases.map((evaluationCase) => formatRetrievalEvaluationCase(evaluationCase).trimEnd()).join('\n\n')}\n`
      : ''}`;

  return {
    arguments: parsed,
    output,
  };
}

export async function main(args = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): Promise<void> {
  try {
    const result = await runRetrievalEvaluationCommand(args, env);
    process.stdout.write(result.output.endsWith('\n') ? result.output : `${result.output}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const wrappedError = error instanceof Error
      ? new Error(`Retrieval evaluation failed: ${message}`, { cause: error })
      : new Error(`Retrieval evaluation failed: ${message}`);
    process.stderr.write(`${wrappedError.message}\n`);
    process.exitCode = 1;
  }
}
