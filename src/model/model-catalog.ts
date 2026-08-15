import { PERSON1_MODEL_ID } from '../shared/constants';

export interface LocalModelInfo {
  modelId: string;
  modelUrl: string;
  runtimeFile: string;
  vramRequiredMb: number;
  contextWindow: number;
  label: string;
  description: string;
  lowResource: boolean;
}

export const LOCAL_MODELS: readonly LocalModelInfo[] = [
  {
    modelId: 'Qwen3-0.6B-q4f16_1-MLC',
    modelUrl: 'https://huggingface.co/mlc-ai/Qwen3-0.6B-q4f16_1-MLC',
    runtimeFile: 'Qwen3-0.6B-q4f16_1_cs1k-webgpu.wasm',
    vramRequiredMb: 1403,
    contextWindow: 4096,
    label: 'Qwen3 0.6B',
    description: 'Fastest option for low-memory or integrated GPUs.',
    lowResource: true,
  },
  {
    modelId: 'Qwen3-1.7B-q4f16_1-MLC',
    modelUrl: 'https://huggingface.co/mlc-ai/Qwen3-1.7B-q4f16_1-MLC',
    runtimeFile: 'Qwen3-1.7B-q4f16_1_cs1k-webgpu.wasm',
    vramRequiredMb: 2037,
    contextWindow: 4096,
    label: 'Qwen3 1.7B',
    description: 'Balanced speed and quality for most laptops.',
    lowResource: true,
  },
  {
    modelId: 'Phi-4-mini-instruct-q4f16_1-MLC',
    modelUrl: 'https://huggingface.co/mlc-ai/Phi-4-mini-instruct-q4f16_1-MLC',
    runtimeFile: 'Phi-4-mini-instruct-q4f16_1_cs1k-webgpu.wasm',
    vramRequiredMb: 3438,
    contextWindow: 4096,
    label: 'Phi-4 Mini Instruct',
    description: 'Strong reasoning on mid-range discrete GPUs.',
    lowResource: false,
  },
  {
    modelId: PERSON1_MODEL_ID,
    modelUrl: 'https://huggingface.co/mlc-ai/Qwen3-4B-q4f16_1-MLC',
    runtimeFile: 'Qwen3-4B-q4f16_1-ctx4k_cs1k-webgpu.wasm',
    vramRequiredMb: 4608,
    contextWindow: 4096,
    label: 'Qwen3 4B',
    description: 'Highest quality; needs about 4.5 GB GPU memory.',
    lowResource: true,
  },
];

export function getLocalModelInfo(modelId: string): LocalModelInfo {
  const info = LOCAL_MODELS.find((model) => model.modelId === modelId);
  if (!info) {
    throw new Error(`Unknown local model id: ${modelId}`);
  }
  return info;
}
