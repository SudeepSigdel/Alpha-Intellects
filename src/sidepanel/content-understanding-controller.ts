import type { ContentFindResult, PageAnswer, PageSummary } from '../contracts/page-understanding-schema';
import type { ContentHighlightResult } from '../content/content-highlighter';
import {
  ContentUnderstandingService,
  type RetrievalDiagnosticsSnapshot,
  type RetrievalMode,
} from '../model/ContentUnderstandingService';
import { getLocalModelManager } from '../model/local-model-manager';
import { getLocalEmbeddingProvider } from '../model/local-embedding-provider';
import { ExtensionController } from './ExtensionController';

export interface ContentUnderstandingRunResult {
  result: ContentFindResult;
  highlight: ContentHighlightResult;
  retrievalMode: RetrievalMode;
}

export interface ContentAnswerRunResult {
  result: PageAnswer;
  highlight: ContentHighlightResult;
  retrievalMode: RetrievalMode;
}

export interface ContentRetrievalStatusView {
  providerStatus: ReturnType<ContentUnderstandingService['getEmbeddingStatus']>;
  mode: RetrievalMode;
  message: string;
}

export interface ContentUnderstandingOperations {
  prepareRetrieval(): Promise<void>;
  getRetrievalStatus(): ContentRetrievalStatusView;
  summarize(): Promise<PageSummary>;
  find(query: string): Promise<ContentUnderstandingRunResult>;
  answer(query: string): Promise<ContentAnswerRunResult>;
  highlight(blockIds: readonly string[], snapshotId: string): Promise<ContentHighlightResult>;
}

export type AsyncStatus = 'idle' | 'loading' | 'success' | 'error';

export interface AsyncState<T> {
  status: AsyncStatus;
  value: T | null;
  error: string | null;
}

export interface ContentUnderstandingState {
  query: string;
  answerQuery: string;
  retrieval: ContentRetrievalStatusView;
  summary: AsyncState<PageSummary>;
  find: AsyncState<ContentUnderstandingRunResult>;
  answer: AsyncState<ContentAnswerRunResult>;
}

type Listener = (state: ContentUnderstandingState) => void;

function createAsyncState<T>(): AsyncState<T> {
  return {
    status: 'idle',
    value: null,
    error: null,
  };
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return typeof error === 'string' ? error : 'Unknown content understanding error';
}

function buildRetrievalStatusView(
  providerStatus: ReturnType<ContentUnderstandingService['getEmbeddingStatus']>,
  diagnostics: RetrievalDiagnosticsSnapshot | null,
): ContentRetrievalStatusView {
  if (providerStatus.status === 'loading') {
    return {
      providerStatus,
      mode: 'none',
      message: 'Preparing semantic search…',
    };
  }

  if (providerStatus.status === 'error') {
    return {
      providerStatus,
      mode: 'lexical',
      message: 'Using keyword search',
    };
  }

  if (providerStatus.status === 'unavailable') {
    return {
      providerStatus,
      mode: 'none',
      message: 'Semantic search unavailable',
    };
  }

  const latest = diagnostics?.find ?? diagnostics?.answer;
  if (latest?.fallbackUsed && latest.mode === 'lexical') {
    return {
      providerStatus,
      mode: 'lexical',
      message: 'Using keyword search',
    };
  }

  return {
    providerStatus,
    mode: latest?.mode === 'lexical' ? 'lexical' : 'hybrid',
    message: 'Semantic search active',
  };
}

function createDefaultOperations(
  controller = new ExtensionController(),
  modelManager = getLocalModelManager(),
): ContentUnderstandingOperations {
  const embeddingProvider = getLocalEmbeddingProvider();
  let latestDiagnostics: RetrievalDiagnosticsSnapshot | null = null;
  const service = new ContentUnderstandingService(
    modelManager.getModel(),
    async () => controller.extractPageContentSnapshot(),
    {
      highlightContentBlocks: async (blockIds, snapshotId) => controller.highlightContentBlocks(blockIds, snapshotId),
      embeddingProvider,
      onRetrievalDiagnostics: (diagnostics) => {
        latestDiagnostics = diagnostics;
      },
    },
  );

  return {
    async prepareRetrieval(): Promise<void> {
      return embeddingProvider.initialize().catch(() => undefined);
    },
    getRetrievalStatus(): ContentRetrievalStatusView {
      return buildRetrievalStatusView(service.getEmbeddingStatus(), latestDiagnostics);
    },
    async summarize(): Promise<PageSummary> {
      await controller.bindToActivePage();
      await modelManager.prepare();
      return service.summarize();
    },
    async find(query: string): Promise<ContentUnderstandingRunResult> {
      await controller.bindToActivePage();
      void embeddingProvider.initialize().catch(() => undefined);
      await modelManager.prepare();
      const result = await service.findContent(query);
      const highlight = await service.highlightContentFindResult(result);
      return {
        result,
        highlight,
        retrievalMode: service.getRetrievalDiagnostics().find?.mode ?? 'none',
      };
    },
    async answer(query: string): Promise<ContentAnswerRunResult> {
      await controller.bindToActivePage();
      void embeddingProvider.initialize().catch(() => undefined);
      await modelManager.prepare();
      const { result, highlight } = await service.answerQuestionAndHighlight(query);
      return {
        result,
        highlight,
        retrievalMode: service.getRetrievalDiagnostics().answer?.mode ?? 'none',
      };
    },
    async highlight(blockIds: readonly string[], snapshotId: string): Promise<ContentHighlightResult> {
      await controller.bindToActivePage();
      return service.highlightContentBlockIds(blockIds, snapshotId);
    },
  };
}

export class ContentUnderstandingController {
  private readonly listeners = new Set<Listener>();
  private readonly operations: ContentUnderstandingOperations;
  private state: ContentUnderstandingState = {
    query: '',
    answerQuery: '',
    retrieval: {
      providerStatus: { status: 'unavailable' },
      mode: 'none',
      message: 'Semantic search unavailable',
    },
    summary: createAsyncState<PageSummary>(),
    find: createAsyncState<ContentUnderstandingRunResult>(),
    answer: createAsyncState<ContentAnswerRunResult>(),
  };

  constructor(operations?: ContentUnderstandingOperations) {
    this.operations = operations ?? createDefaultOperations();
    void this.operations.prepareRetrieval().finally(() => {
      this.refreshRetrievalStatus();
    });
    this.refreshRetrievalStatus();
  }

  getState(): ContentUnderstandingState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setQuery(query: string): void {
    this.state = {
      ...this.state,
      query,
      find: this.state.find.status === 'error'
        ? {
            ...this.state.find,
            error: null,
          }
        : this.state.find,
    };
    this.emit();
  }

  setAnswerQuery(query: string): void {
    this.state = {
      ...this.state,
      answerQuery: query,
      answer: this.state.answer.status === 'error'
        ? {
            ...this.state.answer,
            error: null,
          }
        : this.state.answer,
    };
    this.emit();
  }

  async summarize(): Promise<void> {
    if (this.isBusy()) {
      return;
    }

    this.updateSummary({
      status: 'loading',
      error: null,
    });

    try {
      const summary = await this.operations.summarize();
      this.updateSummary({
        status: 'success',
        value: summary,
        error: null,
      });
      this.refreshRetrievalStatus();
    } catch (error) {
      this.updateSummary({
        status: 'error',
        error: describeError(error),
      });
      this.refreshRetrievalStatus();
    }
  }

  async find(query?: string): Promise<void> {
    if (this.isBusy()) {
      return;
    }

    const sourceQuery = query ?? this.state.query;
    const normalizedQuery = sourceQuery.trim();
    this.state = {
      ...this.state,
      query: sourceQuery,
    };

    if (normalizedQuery.length === 0) {
      this.updateFind({
        status: 'error',
        error: 'Enter a content search query.',
      });
      return;
    }

    this.updateFind({
      status: 'loading',
      error: null,
    });
    this.refreshRetrievalStatus();

    try {
      const result = await this.operations.find(normalizedQuery);
      this.updateFind({
        status: 'success',
        value: result,
        error: null,
      });
      this.updateRetrievalStatus(this.operations.getRetrievalStatus());
    } catch (error) {
      this.updateFind({
        status: 'error',
        error: describeError(error),
      });
      this.refreshRetrievalStatus();
    }
  }

  async answer(query?: string): Promise<void> {
    if (this.isBusy()) {
      return;
    }

    const sourceQuery = query ?? this.state.answerQuery;
    const normalizedQuery = sourceQuery.trim();
    this.state = {
      ...this.state,
      answerQuery: sourceQuery,
    };

    if (normalizedQuery.length === 0) {
      this.updateAnswer({
        status: 'error',
        error: 'Enter a page question.',
      });
      return;
    }

    this.updateAnswer({
      status: 'loading',
      error: null,
    });
    this.refreshRetrievalStatus();

    try {
      const result = await this.operations.answer(normalizedQuery);
      this.updateAnswer({
        status: 'success',
        value: result,
        error: null,
      });
      this.updateRetrievalStatus(this.operations.getRetrievalStatus());
    } catch (error) {
      this.updateAnswer({
        status: 'error',
        error: describeError(error),
      });
      this.refreshRetrievalStatus();
    }
  }

  async jumpToSource(blockId: string): Promise<void> {
    const current = this.state.answer.value;
    if (!current) {
      return;
    }

    try {
      await this.operations.highlight([blockId], current.result.snapshotId);
    } catch (error) {
      this.updateAnswer({
        error: describeError(error),
      });
    }
  }

  private isBusy(): boolean {
    return this.state.summary.status === 'loading'
      || this.state.find.status === 'loading'
      || this.state.answer.status === 'loading';
  }

  private updateSummary(patch: Partial<AsyncState<PageSummary>>): void {
    this.state = {
      ...this.state,
      summary: {
        ...this.state.summary,
        ...patch,
      },
    };
    this.emit();
  }

  private updateFind(patch: Partial<AsyncState<ContentUnderstandingRunResult>>): void {
    this.state = {
      ...this.state,
      find: {
        ...this.state.find,
        ...patch,
      },
    };
    this.emit();
  }

  private updateAnswer(patch: Partial<AsyncState<ContentAnswerRunResult>>): void {
    this.state = {
      ...this.state,
      answer: {
        ...this.state.answer,
        ...patch,
      },
    };
    this.emit();
  }

  private refreshRetrievalStatus(): void {
    this.updateRetrievalStatus(this.operations.getRetrievalStatus());
  }

  private updateRetrievalStatus(retrieval: ContentRetrievalStatusView): void {
    this.state = {
      ...this.state,
      retrieval,
    };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}

export { createDefaultOperations as createDefaultContentUnderstandingOperations };
