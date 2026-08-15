import type { InferenceProgressMessage, InferenceRequestInput } from '../contracts/message-schema';
import type { PromptTaskIntent } from '../contracts/task-intent-schema';
import type { BrowserTaskPlan, GeneratedFieldContent } from '../contracts/browser-task-plan-schema';
import { PERSON1_MODEL_ID } from '../shared/constants';
import { AEGIS_MODEL_VERSION, AEGIS_MODEL_VRAM_MB } from './webllm-app-config';
import { getLocalModelInfo, LOCAL_MODELS, type LocalModelInfo } from './model-catalog';
import WebLLMModel from './WebLLMModel';

export type LocalModelStatus =
  | 'checking'
  | 'not-downloaded'
  | 'downloading'
  | 'initializing'
  | 'ready'
  | 'unsupported'
  | 'error';

export interface LocalModelState {
  status: LocalModelStatus;
  progress: number;
  message: string;
  modelVersion: string;
  requiredVramMb: number;
  modelId: string;
  error?: string;
}

type Listener = (state: LocalModelState) => void;
type ProgressListener = (message: InferenceProgressMessage) => void;

function hasWebGPU(): boolean {
  return typeof navigator !== 'undefined' && navigator.gpu !== undefined;
}

function describeSetupError(error: unknown): string {
  if (error && typeof error === 'object') {
    const candidate = error as { message?: unknown; details?: unknown; code?: unknown };
    const message = typeof candidate.message === 'string' ? candidate.message : 'Local model setup failed.';
    const details = typeof candidate.details === 'string' ? candidate.details.trim() : '';
    const code = typeof candidate.code === 'string' ? candidate.code : '';
    return [code, message, details].filter((part, index, parts) => part && parts.indexOf(part) === index).join(': ');
  }
  return String(error);
}

function setupRequestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}`;
}

const MODEL_PREFERENCES_KEY = 'localModelPreferences';

async function readStoredModelId(): Promise<string> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return PERSON1_MODEL_ID;
  const result = await chrome.storage.local.get(MODEL_PREFERENCES_KEY);
  const value = result?.[MODEL_PREFERENCES_KEY];
  if (value && typeof value === 'object' && typeof (value as { modelId?: unknown }).modelId === 'string') {
    const modelId = (value as { modelId: string }).modelId;
    try {
      getLocalModelInfo(modelId);
      return modelId;
    } catch {
      return PERSON1_MODEL_ID;
    }
  }
  return PERSON1_MODEL_ID;
}

async function persistSelectedModelId(modelId: string): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await chrome.storage.local.set({ [MODEL_PREFERENCES_KEY]: { modelId } });
}

export class LocalModelManager {
  private readonly listeners = new Set<Listener>();
  private readonly progressListeners = new Set<ProgressListener>();
  private readonly model: WebLLMModel;
  private initialized = false;
  private preparePromise: Promise<void> | null = null;
  private preferenceLoaded = false;
  private selectedModelId = PERSON1_MODEL_ID;
  private state: LocalModelState = {
    status: 'checking',
    progress: 0,
    message: 'Checking local model availability…',
    modelVersion: AEGIS_MODEL_VERSION,
    requiredVramMb: AEGIS_MODEL_VRAM_MB,
    modelId: PERSON1_MODEL_ID,
  };

  constructor(model?: WebLLMModel) {
    this.model = model ?? new WebLLMModel({}, { onProgress: (message) => this.handleProgress(message) });
  }

  getState(): LocalModelState {
    return this.state;
  }

  getSelectedModelId(): string {
    return this.selectedModelId;
  }

  getModelOptions(): readonly LocalModelInfo[] {
    return LOCAL_MODELS;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getModel(): WebLLMModel {
    return this.model;
  }

  subscribeInferenceProgress(listener: ProgressListener): () => void {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }

  async selectModel(modelId: string): Promise<void> {
    if (modelId === this.selectedModelId) return;
    this.selectedModelId = modelId;
    const info = getLocalModelInfo(modelId);
    this.initialized = false;
    this.preparePromise = null;
    this.update({
      status: 'checking',
      progress: 0,
      message: 'Switching local model…',
      modelVersion: info.label,
      requiredVramMb: info.vramRequiredMb,
      modelId,
    });
    await persistSelectedModelId(modelId);
    this.preferenceLoaded = true;
    await this.check();
  }

  private async runPreparedStructured<T>(run: () => Promise<T>): Promise<T> {
    await this.prepare();
    try {
      return await run();
    } catch (error) {
      this.update({
        status: 'ready',
        progress: 1,
        message: 'Local model is ready. The previous inference failed without changing the installation.',
      });
      throw error;
    }
  }

  async inferTaskPlan(request: InferenceRequestInput): Promise<BrowserTaskPlan> {
    return this.runPreparedStructured(() => this.model.generateTaskPlan(request));
  }

  async generateFieldContent(request: InferenceRequestInput): Promise<GeneratedFieldContent> {
    return this.runPreparedStructured(() => this.model.generateFieldContent(request));
  }

  async inferTaskIntent(request: InferenceRequestInput): Promise<PromptTaskIntent> {
    await this.prepare();
    try {
      return await this.model.generateTaskIntent(request);
    } catch (error) {
      // Inference failure must never leave the setup card stuck on a transient
      // INITIALIZING progress event. The cached model remains available for a
      // later action request or explicit retry.
      this.update({
        status: 'ready',
        progress: 1,
        message: 'Local model is ready. The previous task analysis failed without changing the installation.',
      });
      throw error;
    }
  }

  async check(): Promise<LocalModelState> {
    if (!hasWebGPU()) {
      return this.update({
        status: 'unsupported',
        progress: 0,
        message: 'WebGPU is unavailable. AegisWeb cannot run the local model on this browser/device.',
      });
    }

    try {
      if (!this.preferenceLoaded) {
        const stored = await readStoredModelId();
        this.preferenceLoaded = true;
        if (stored !== this.selectedModelId) {
          this.selectedModelId = stored;
          const info = getLocalModelInfo(stored);
          this.initialized = false;
          this.preparePromise = null;
          this.update({
            status: 'checking',
            progress: 0,
            message: 'Loading the stored local model preference…',
            modelId: info.modelId,
          });
        }
      }
      await this.ensureInitialized();
      const cached = await this.model.isModelCached(setupRequestId('model-status'), this.selectedModelId);
      if (!cached) {
        return this.update({
          status: 'not-downloaded',
          progress: 0,
          message: 'The local model weights have not been downloaded yet.',
        });
      }

      await this.prepare();
      return this.state;
    } catch (error) {
      return this.fail(error);
    }
  }

  async prepare(): Promise<void> {
    if (this.state.status === 'ready') return;
    if (this.preparePromise) return this.preparePromise;
    if (!hasWebGPU()) {
      this.update({
        status: 'unsupported',
        progress: 0,
        message: 'WebGPU is unavailable. AegisWeb cannot run the local model on this browser/device.',
      });
      throw new Error(this.state.message);
    }

    this.preparePromise = (async () => {
      try {
        const info = getLocalModelInfo(this.selectedModelId);
        await this.ensureInitialized();
        this.update({
          status: 'downloading',
          progress: Math.max(this.state.progress, 0.01),
          message: 'Downloading and caching the local model…',
          modelVersion: info.label,
          requiredVramMb: info.vramRequiredMb,
          modelId: info.modelId,
        });
        await this.model.prepare(setupRequestId('model-prepare'), this.selectedModelId);
        this.update({
          status: 'ready',
          progress: 1,
          message: 'Local model is downloaded, initialized, and ready.',
        });
        await this.persistReadyMetadata();
      } catch (error) {
        this.fail(error);
        throw error;
      } finally {
        this.preparePromise = null;
      }
    })();

    return this.preparePromise;
  }

  async unloadSelectedModel(): Promise<void> {
    if (!this.initialized) return;
    try {
      await this.model.unloadModel(setupRequestId('model-unload'), this.selectedModelId);
    } finally {
      this.initialized = false;
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    await this.model.initialize();
    this.initialized = true;
  }

  private handleProgress(message: InferenceProgressMessage): void {
    for (const listener of this.progressListeners) listener(message);
    if (message.phase !== 'initializing' && message.phase !== 'loading-model') return;
    const progress = typeof message.progress === 'number'
      ? Math.min(1, Math.max(0, message.progress))
      : this.state.progress;
    this.update({
      status: message.phase === 'initializing' ? 'initializing' : 'downloading',
      progress,
      message: message.text,
    });
  }

  private update(next: Pick<LocalModelState, 'status' | 'progress' | 'message'> & Partial<Pick<LocalModelState, 'modelId' | 'modelVersion' | 'requiredVramMb'>> & { error?: string }): LocalModelState {
    this.state = {
      ...this.state,
      ...next,
      error: next.error,
    };
    for (const listener of this.listeners) listener(this.state);
    return this.state;
  }

  private fail(error: unknown): LocalModelState {
    const message = describeSetupError(error);
    return this.update({
      status: 'error',
      progress: 0,
      message: 'Local model setup failed.',
      error: message,
    });
  }

  private async persistReadyMetadata(): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    await chrome.storage.local.set({
      modelInstallation: {
        modelVersion: this.selectedModelId,
        ready: true,
        verifiedAt: new Date().toISOString(),
      },
    });
  }
}

let sharedManager: LocalModelManager | null = null;

export function getLocalModelManager(): LocalModelManager {
  sharedManager ??= new LocalModelManager();
  return sharedManager;
}
