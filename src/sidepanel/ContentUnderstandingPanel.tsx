import React, { useEffect, useState } from 'react';

import { sortMatches } from '../model/ContentUnderstandingService';
import type { ContentFindResult, PageAnswer, PageSummary } from '../contracts/page-understanding-schema';
import { ContentUnderstandingController, type ContentUnderstandingState } from './content-understanding-controller';

function StatusDot({ color }: { color: string }) {
  return (
    <span className="relative inline-flex h-2 w-2" aria-hidden="true">
      <span className={`absolute inline-flex h-full w-full rounded-full opacity-60 ${color}`} />
      <span className={`relative inline-flex h-2 w-2 rounded-full ${color}`} />
    </span>
  );
}

function operationBusy(state: ContentUnderstandingState): boolean {
  return state.summary.status === 'loading' || state.find.status === 'loading' || state.answer.status === 'loading';
}

function renderSummary(summary: PageSummary): React.ReactNode {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-medium text-zinc-200">{summary.summary}</p>
      </div>

      <div>
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Key points</h4>
        <ul className="mt-1.5 space-y-1.5">
          {summary.keyPoints.map((point, index) => (
            <li key={`${index}-${point}`} className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs leading-5 text-zinc-300">
              {point}
            </li>
          ))}
        </ul>
      </div>

      {summary.sections && summary.sections.length > 0 ? (
        <div>
          <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Sections</h4>
          <div className="mt-1.5 space-y-2">
            {summary.sections.map((section) => (
              <div key={`${section.title}-${section.summary}`} className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2">
                <p className="text-xs font-semibold text-zinc-200">{section.title}</p>
                <p className="mt-1 text-xs leading-5 text-zinc-400">{section.summary}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function renderAnswer(answer: PageAnswer): React.ReactNode {
  const status = answer.status === 'insufficient_evidence'
    ? 'I could not find enough information on this page to answer confidently.'
    : null;

  return (
    <div className="space-y-3">
      <p className="text-sm leading-6 text-zinc-200">{answer.answer}</p>
      {status ? (
        <p className="rounded-md border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs leading-5 text-amber-300">
          {status}
        </p>
      ) : null}
      <div>
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Sources</h4>
        {answer.evidence.length === 0 ? (
          <p className="mt-1.5 rounded-md border border-dashed border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-500">
            No supporting sources were selected for this answer.
          </p>
        ) : (
          <div className="mt-1.5 space-y-2">
            {answer.evidence.map((item) => (
              <div key={`${item.blockId}-${item.reason}`} data-block-id={item.blockId} className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${
                    item.relevance === 'high'
                      ? 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30'
                      : item.relevance === 'medium'
                        ? 'bg-sky-400/10 text-sky-300 ring-sky-400/30'
                        : 'bg-zinc-800 text-zinc-300 ring-zinc-700'
                  }`}>
                    {item.relevance.toUpperCase()}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500">{item.blockId}</span>
                </div>
                <p className="mt-2 text-xs leading-5 text-zinc-300">{item.reason}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function renderFindResult(result: ContentFindResult): React.ReactNode {
  const matches = sortMatches(result.matches);

  if (matches.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-zinc-700 bg-zinc-950 px-3 py-3 text-xs text-zinc-500">
        No relevant content blocks were found on this page.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {matches.map((match) => (
        <div
          key={match.blockId}
          data-block-id={match.blockId}
          className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${
              match.relevance === 'high'
                ? 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/30'
                : match.relevance === 'medium'
                  ? 'bg-sky-400/10 text-sky-300 ring-sky-400/30'
                  : 'bg-zinc-800 text-zinc-300 ring-zinc-700'
            }`}>
              {match.relevance.toUpperCase()}
            </span>
            <span className="font-mono text-[10px] text-zinc-500">{match.blockId}</span>
          </div>
          <p className="mt-2 text-xs leading-5 text-zinc-300">{match.reason}</p>
        </div>
      ))}
    </div>
  );
}

export interface ContentUnderstandingPanelViewProps {
  state: ContentUnderstandingState;
  onQueryChange: (query: string) => void;
  onAnswerQueryChange: (query: string) => void;
  onSummarize: () => void;
  onFind: () => void;
  onAsk: () => void;
  onJumpToSource: (blockId: string) => void;
}

export function ContentUnderstandingPanelView({
  state,
  onQueryChange,
  onAnswerQueryChange,
  onSummarize,
  onFind,
  onAsk,
  onJumpToSource,
}: ContentUnderstandingPanelViewProps): React.ReactElement {
  const busy = operationBusy(state);
  const summaryLoading = state.summary.status === 'loading';
  const findLoading = state.find.status === 'loading';
  const answerLoading = state.answer.status === 'loading';

  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium text-zinc-200">Page content understanding</h2>
            <p className="mt-1 text-xs text-zinc-500">Summaries and find results stay grounded in the visible page content.</p>
          </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-[11px] font-medium text-sky-300">
          <StatusDot color="bg-sky-400" />
          Trusted content
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2">
          <div className="flex items-center gap-2">
            <StatusDot color={state.retrieval.providerStatus.status === 'loading' ? 'bg-amber-400' : state.retrieval.providerStatus.status === 'ready' ? 'bg-emerald-400' : 'bg-zinc-500'} />
            <span className="text-xs text-zinc-300">{state.retrieval.message}</span>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-wide text-zinc-500">
            {state.retrieval.mode === 'hybrid' ? 'semantic' : state.retrieval.mode === 'lexical' ? 'keyword' : 'none'}
          </span>
        </div>

        <div className="mt-3 space-y-3">
        <div className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-medium text-zinc-200">Summarize page</h3>
              <p className="mt-1 text-xs leading-5 text-zinc-500">
                Produce a concise structured summary, key points, and optional section summaries.
              </p>
            </div>
            <button
              type="button"
              onClick={onSummarize}
              disabled={busy}
              className="inline-flex shrink-0 items-center justify-center rounded-md bg-emerald-400 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
            >
              {summaryLoading ? 'Summarizing…' : 'Summarize page'}
            </button>
          </div>

          {summaryLoading ? (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full w-1/2 animate-pulse rounded-full bg-emerald-400" />
            </div>
          ) : null}

          {state.summary.error ? (
            <p className="mt-3 rounded-md border border-red-400/20 bg-red-400/5 px-3 py-2 text-xs leading-5 text-red-300">
              {state.summary.error}
            </p>
          ) : null}

          {!summaryLoading && state.summary.value ? (
            <div className="mt-3">{renderSummary(state.summary.value)}</div>
          ) : null}
        </div>

        <div className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-3">
          <div>
            <h3 className="text-sm font-medium text-zinc-200">Find on page</h3>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              Search the visible content for a natural-language question or topic.
            </p>
          </div>

          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              onFind();
            }}
          >
            <input
              type="text"
              value={state.query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Find the refund deadline"
              className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-sky-400/60 focus:outline-none focus:ring-1 focus:ring-sky-400/30 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || state.query.trim().length === 0}
              className="inline-flex items-center justify-center rounded-md bg-sky-400 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
            >
              {findLoading ? 'Finding…' : 'Find on page'}
            </button>
          </form>

          {findLoading ? (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full w-1/2 animate-pulse rounded-full bg-sky-400" />
            </div>
          ) : null}

          {state.find.error ? (
            <p className="mt-3 rounded-md border border-red-400/20 bg-red-400/5 px-3 py-2 text-xs leading-5 text-red-300">
              {state.find.error}
            </p>
          ) : null}

          {!findLoading && state.find.value ? (
            <div className="mt-3 space-y-3">
              <p className="text-xs leading-5 text-zinc-500">
                Highlighted the best matching content block on the live page.
              </p>
              {state.find.value.highlight.missingBlockIds.length > 0 ? (
                <p className="rounded-md border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs leading-5 text-amber-300">
                  Some referenced blocks were not present in the live page and could not be highlighted.
                </p>
              ) : null}
              <p className="text-[11px] uppercase tracking-wide text-zinc-500">
                Retrieval: {state.find.value.retrievalMode === 'hybrid' ? 'Semantic' : state.find.value.retrievalMode === 'lexical' ? 'Keyword' : 'None'}
              </p>
              {renderFindResult(state.find.value.result)}
            </div>
          ) : null}
        </div>

        <div className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-3">
          <div>
            <h3 className="text-sm font-medium text-zinc-200">Ask this page</h3>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              Ask a natural-language question and get a grounded answer with evidence blocks.
            </p>
          </div>

          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              onAsk();
            }}
          >
            <input
              type="text"
              value={state.answerQuery}
              onChange={(event) => onAnswerQueryChange(event.target.value)}
              placeholder="What is the refund deadline?"
              className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none focus:ring-1 focus:ring-emerald-400/30 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || state.answerQuery.trim().length === 0}
              className="inline-flex items-center justify-center rounded-md bg-emerald-400 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
            >
              {answerLoading ? 'Answering…' : 'Ask this page'}
            </button>
          </form>

          {answerLoading ? (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full w-1/2 animate-pulse rounded-full bg-emerald-400" />
            </div>
          ) : null}

          {state.answer.error ? (
            <p className="mt-3 rounded-md border border-red-400/20 bg-red-400/5 px-3 py-2 text-xs leading-5 text-red-300">
              {state.answer.error}
            </p>
          ) : null}

          {!answerLoading && state.answer.value ? (
            <div className="mt-3 space-y-3">
              {renderAnswer(state.answer.value.result)}
              <p className="text-[11px] uppercase tracking-wide text-zinc-500">
                Retrieval: {state.answer.value.retrievalMode === 'hybrid' ? 'Semantic' : state.answer.value.retrievalMode === 'lexical' ? 'Keyword' : 'None'}
              </p>
              {state.answer.value.highlight.missingBlockIds.length > 0 ? (
                <p className="rounded-md border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs leading-5 text-amber-300">
                  Some answer sources were not present in the live page and could not be highlighted.
                </p>
              ) : null}
              {state.answer.value.result.evidence.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Jump to source</h4>
                  <div className="flex flex-wrap gap-2">
                    {state.answer.value.result.evidence.map((item) => (
                      <button
                        key={`${item.blockId}-${item.reason}`}
                        type="button"
                        onClick={() => onJumpToSource(item.blockId)}
                        className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-emerald-400/50 hover:bg-emerald-400/10"
                      >
                        Jump to {item.blockId}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function ContentUnderstandingPanel(): React.ReactElement {
  const [controller] = useState(() => new ContentUnderstandingController());
  const [state, setState] = useState(() => controller.getState());

  useEffect(() => controller.subscribe(setState), [controller]);

  return (
    <ContentUnderstandingPanelView
      state={state}
      onQueryChange={(query) => controller.setQuery(query)}
      onAnswerQueryChange={(query) => controller.setAnswerQuery(query)}
      onSummarize={() => void controller.summarize()}
      onFind={() => void controller.find()}
      onAsk={() => void controller.answer()}
      onJumpToSource={(blockId) => void controller.jumpToSource(blockId)}
    />
  );
}
