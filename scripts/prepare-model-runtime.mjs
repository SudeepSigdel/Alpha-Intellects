/* global Buffer, console, fetch */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const modelRuntimeBaseUrl =
  'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_84/base';

// The executable WebLLM WASM runtimes pinned to the web-llm v0.2.84 model
// version. Each entry is verified by SHA-256 before it is accepted.
const webllmRuntimes = [
  {
    fileName: 'Qwen3-0.6B-q4f16_1_cs1k-webgpu.wasm',
    url: `${modelRuntimeBaseUrl}/Qwen3-0.6B-q4f16_1_cs1k-webgpu.wasm`,
    sha256: '4db800b24119204e1a0386e8a12e084d5012aa60f77c5bffad362f20498df912',
  },
  {
    fileName: 'Qwen3-1.7B-q4f16_1_cs1k-webgpu.wasm',
    url: `${modelRuntimeBaseUrl}/Qwen3-1.7B-q4f16_1_cs1k-webgpu.wasm`,
    sha256: '8161aaa4b40bccf19fcedb2f2e8c221eb9efb72d2198681f1958c9c1e05a682f',
  },
  {
    fileName: 'Phi-4-mini-instruct-q4f16_1_cs1k-webgpu.wasm',
    url: `${modelRuntimeBaseUrl}/Phi-4-mini-instruct-q4f16_1_cs1k-webgpu.wasm`,
    sha256: '5d24b86a0bab130f0ab04bd7a208294423ff69c8f35c3254c873bf17fb7020d6',
  },
];

const transformersSourceUrl =
  'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_84/base/Qwen2-0.5B-Instruct-q4f16_1_cs1k-webgpu.wasm';
const transformersExpectedSha256 = '611b584fd44af2789416395603965a6bc074f2127188af597f4dda016fbdab19';
const transformersOutputPath = resolve('public/models/Qwen2-0.5B-Instruct-q4f16_1-webgpu.wasm');

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function readVerifiedFile(outputPath, expectedSha256) {
  try {
    const bytes = await readFile(outputPath);
    return sha256(bytes) === expectedSha256 ? bytes : null;
  } catch {
    return null;
  }
}

async function ensureRuntime(entry) {
  const outputPath = resolve('public/models', entry.fileName);
  const existing = await readVerifiedFile(outputPath, entry.sha256);
  if (existing) {
    console.log(`[aegisweb] verified ${entry.fileName} (${existing.length} bytes)`);
    return;
  }
  console.log(`[aegisweb] downloading ${entry.fileName}`);
  const response = await fetch(entry.url);
  if (!response.ok) {
    throw new Error(`Failed to download ${entry.fileName}: HTTP ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const actualSha256 = sha256(bytes);
  if (entry.sha256 && actualSha256 !== entry.sha256) {
    throw new Error(`Runtime integrity mismatch for ${entry.fileName}: expected ${entry.sha256}, received ${actualSha256}`);
  }
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, bytes);
  console.log(`[aegisweb] downloaded ${entry.fileName} (${bytes.length} bytes)`);
}

async function ensureTransformersRuntime() {
  const existing = await readVerifiedFile(transformersOutputPath, transformersExpectedSha256);
  if (existing) {
    console.log(`[aegisweb] verified Qwen2-0.5B-Instruct runtime (${existing.length} bytes)`);
    return;
  }
  console.log('[aegisweb] downloading the pinned transformers model runtime');
  const response = await fetch(transformersSourceUrl);
  if (!response.ok) {
    throw new Error(`Failed to download transformers model runtime: HTTP ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const actualSha256 = sha256(bytes);
  if (actualSha256 !== transformersExpectedSha256) {
    throw new Error(`Transformers model runtime integrity mismatch: expected ${transformersExpectedSha256}, received ${actualSha256}`);
  }
  await mkdir(dirname(transformersOutputPath), { recursive: true });
  await writeFile(transformersOutputPath, bytes);
  console.log(`[aegisweb] verified transformers model runtime ${transformersExpectedSha256} (${bytes.length} bytes)`);
}

for (const runtime of webllmRuntimes) {
  await ensureRuntime(runtime);
}
await ensureTransformersRuntime();
