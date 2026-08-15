/* global Buffer, console, fetch */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const sourceUrl =
  'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_84/base/Qwen2-0.5B-Instruct-q4f16_1_cs1k-webgpu.wasm';
const expectedSha256 = '611b584fd44af2789416395603965a6bc074f2127188af597f4dda016fbdab19';
const outputPath = resolve('public/models/Qwen2-0.5B-Instruct-q4f16_1-webgpu.wasm');

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function readVerifiedFile() {
  try {
    const bytes = await readFile(outputPath);
    return sha256(bytes) === expectedSha256 ? bytes : null;
  } catch {
    return null;
  }
}

let bytes = await readVerifiedFile();
if (!bytes) {
  console.log('[aegisweb] downloading the pinned WebLLM model runtime');
  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(`Failed to download model runtime: HTTP ${response.status}`);
  }
  bytes = Buffer.from(await response.arrayBuffer());
  const actualSha256 = sha256(bytes);
  if (actualSha256 !== expectedSha256) {
    throw new Error(`Model runtime integrity mismatch: expected ${expectedSha256}, received ${actualSha256}`);
  }
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, bytes);
}

console.log(`[aegisweb] verified model runtime ${expectedSha256} (${bytes.length} bytes)`);
