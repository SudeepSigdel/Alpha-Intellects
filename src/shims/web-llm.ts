import { PERSON1_MODEL_ID } from '../shared/constants';

export interface InitProgressReport {
  progress?: number;
  timeElapsed: number;
  text: string;
}

export type InitProgressCallback = (report: InitProgressReport) => void;

export interface MLCEngine {
  chat: {
    completions: {
      create: (options: Record<string, unknown>) => Promise<unknown>;
    };
  };
  interruptGenerate: () => void;
  unload: () => Promise<void>;
}

export interface PrebuiltModelConfig {
  model_id: string;
}

export interface PrebuiltAppConfig {
  model_list: PrebuiltModelConfig[];
}

export const prebuiltAppConfig: PrebuiltAppConfig = {
  model_list: [
    {
      model_id: PERSON1_MODEL_ID,
    },
  ],
};

function createStubEngine(): MLCEngine {
  return {
    chat: {
      completions: {
        create: async () => {
          throw new Error('The local WebLLM compatibility stub cannot generate text.');
        },
      },
    },
    interruptGenerate: () => undefined,
    unload: async () => undefined,
  };
}

export async function CreateMLCEngine(
  _modelId: string,
  engineConfig?: { initProgressCallback?: InitProgressCallback },
  _chatOpts?: unknown,
): Promise<MLCEngine> {
  void _chatOpts;

  engineConfig?.initProgressCallback?.({
    progress: 1,
    timeElapsed: 0,
    text: 'Using local WebLLM compatibility stub.',
  });

  return createStubEngine();
}

export async function CreateWebWorkerMLCEngine(
  _modelId: string,
  engineConfig?: { initProgressCallback?: InitProgressCallback },
  _chatOpts?: unknown,
): Promise<MLCEngine> {
  return CreateMLCEngine(_modelId, engineConfig, _chatOpts);
}
