#!/usr/bin/env node
/* global console, process */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const DEFAULT_MODEL = 'Qwen3-4B-q4f16_1-MLC';
const DEFAULT_MAX_TOKENS = 256;

const MODEL_ALIASES = new Map([
  ['Qwen3-4B-q4f16_1-MLC', 'onnx-community/Qwen3-4B-ONNX'],
  ['mlc-ai/Qwen3-4B-q4f16_1-MLC', 'onnx-community/Qwen3-4B-ONNX'],
  ['Qwen2.5-0.5B-Instruct-q4f16_1-MLC', 'onnx-community/Qwen2.5-0.5B-Instruct'],
  ['mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC', 'onnx-community/Qwen2.5-0.5B-Instruct'],
]);

const HELP = `
AegisWeb local model tester

Usage:
  npm run test:model -- --query "Your question"
  npm run test:model -- "Your question"
  npm run test:model                         # interactive prompt

Options:
  -q, --query <text>          Query/task to send to the model
  -c, --context <text>        Optional context added after the task
  -m, --model <id>            Hugging Face model ID or supported MLC alias
  -p, --path <directory>      Local Transformers/ONNX model directory
  -d, --device <device>       Device such as auto, cpu, webgpu, or wasm
  -t, --temperature <number>  Sampling temperature; 0 uses greedy decoding
      --max-tokens <number>   Maximum generated tokens (default: 256)
  -o, --output <file>         Save query, response, timings, and config as JSON
      --json                  Print the final result as JSON
  -h, --help                  Show this help

Environment variable alternatives:
  AEGISWEB_MODEL_ID, AEGISWEB_MODEL_PATH, AEGISWEB_MODEL_DEVICE,
  AEGISWEB_MODEL_TEMPERATURE, AEGISWEB_MODEL_MAX_TOKENS

Examples:
  npm run test:model -- -q "What is zero-trust security?"
  npm run test:model -- -q "Summarize this" -c "AegisWeb runs models locally."
  npm run test:model -- -q "Return valid JSON" --max-tokens 100 -o output/model-result.json
  npm run test:model -- -q "Hello" -m onnx-community/Qwen2.5-0.5B-Instruct
`;

function requireValue(args, index, option) {
  const value = args[index + 1];
  if (value === undefined || value.startsWith('-')) {
    throw new Error(`${option} requires a value.`);
  }
  return value;
}

function parseFiniteNumber(value, option, { minimum = -Infinity, integer = false } = {}) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || (integer && !Number.isInteger(parsed))) {
    throw new Error(`${option} must be ${integer ? 'an integer' : 'a number'} greater than or equal to ${minimum}.`);
  }
  return parsed;
}

export function parseArguments(args, env = process.env) {
  const options = {
    query: undefined,
    context: undefined,
    model: env.AEGISWEB_MODEL_ID || DEFAULT_MODEL,
    modelPath: env.AEGISWEB_MODEL_PATH,
    device: env.AEGISWEB_MODEL_DEVICE || 'auto',
    temperature: env.AEGISWEB_MODEL_TEMPERATURE === undefined
      ? 0
      : parseFiniteNumber(env.AEGISWEB_MODEL_TEMPERATURE, 'AEGISWEB_MODEL_TEMPERATURE', { minimum: 0 }),
    maxTokens: env.AEGISWEB_MODEL_MAX_TOKENS === undefined
      ? DEFAULT_MAX_TOKENS
      : parseFiniteNumber(env.AEGISWEB_MODEL_MAX_TOKENS, 'AEGISWEB_MODEL_MAX_TOKENS', { minimum: 1, integer: true }),
    output: undefined,
    json: false,
    help: false,
  };
  const positional = [];

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];

    switch (argument) {
      case '-q':
      case '--query':
        options.query = requireValue(args, index, argument);
        index += 1;
        break;
      case '-c':
      case '--context':
        options.context = requireValue(args, index, argument);
        index += 1;
        break;
      case '-m':
      case '--model':
        options.model = requireValue(args, index, argument);
        index += 1;
        break;
      case '-p':
      case '--path':
        options.modelPath = requireValue(args, index, argument);
        index += 1;
        break;
      case '-d':
      case '--device':
        options.device = requireValue(args, index, argument);
        index += 1;
        break;
      case '-t':
      case '--temperature':
        options.temperature = parseFiniteNumber(requireValue(args, index, argument), argument, { minimum: 0 });
        index += 1;
        break;
      case '--max-tokens':
        options.maxTokens = parseFiniteNumber(requireValue(args, index, argument), argument, {
          minimum: 1,
          integer: true,
        });
        index += 1;
        break;
      case '-o':
      case '--output':
        options.output = requireValue(args, index, argument);
        index += 1;
        break;
      case '--json':
        options.json = true;
        break;
      case '-h':
      case '--help':
        options.help = true;
        break;
      default:
        if (argument.startsWith('-')) {
          throw new Error(`Unknown option: ${argument}`);
        }
        positional.push(argument);
    }
  }

  if (!options.query && positional.length > 0) {
    options.query = positional.join(' ');
  }

  return options;
}

export function resolveModelSource(options) {
  if (options.modelPath) {
    return resolve(options.modelPath);
  }
  return MODEL_ALIASES.get(options.model) || options.model;
}

function buildPrompt(query, context) {
  const cleanQuery = query.trim();
  const cleanContext = context?.trim();
  return cleanContext ? `Task: ${cleanQuery}\nContext: ${cleanContext}` : `Task: ${cleanQuery}`;
}

function normalizeGeneratedText(output, prompt) {
  const candidate = Array.isArray(output) ? output[0] : output;
  const text = typeof candidate === 'string'
    ? candidate
    : candidate && typeof candidate === 'object'
      ? candidate.generated_text ?? candidate.text
      : undefined;

  if (typeof text !== 'string') {
    throw new Error(`Unexpected model output: ${JSON.stringify(output)}`);
  }

  const trimmed = text.trim();
  return trimmed.startsWith(prompt) ? trimmed.slice(prompt.length).trimStart() : trimmed;
}

async function readInteractiveQuery() {
  if (!stdin.isTTY) {
    return '';
  }

  const readline = createInterface({ input: stdin, output: stdout });
  try {
    return (await readline.question('Enter a query for the model: ')).trim();
  } finally {
    readline.close();
  }
}

async function saveResult(path, result) {
  const absolutePath = resolve(path);
  await mkdir(dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  return absolutePath;
}

export async function runModelTest(options) {
  const query = options.query?.trim() || await readInteractiveQuery();
  if (!query) {
    throw new Error('No query was provided. Use --query "..." or run the command in an interactive terminal.');
  }

  const modelSource = resolveModelSource(options);
  const prompt = buildPrompt(query, options.context);

  console.log('\nAegisWeb model test');
  console.log('-------------------');
  console.log(`Requested model : ${options.model}`);
  console.log(`Runtime source  : ${modelSource}`);
  console.log(`Device          : ${options.device}`);
  console.log(`Max tokens      : ${options.maxTokens}`);
  console.log(`Temperature     : ${options.temperature}`);
  console.log('\nLoading model (the first run may download and cache model files)...');

  const loadStartedAt = performance.now();
  const { pipeline } = await import('@huggingface/transformers');
  const generator = await pipeline('text-generation', modelSource, { device: options.device });
  const loadMs = Math.round(performance.now() - loadStartedAt);

  console.log(`Model ready in ${(loadMs / 1000).toFixed(2)} seconds.`);
  console.log('\nGenerating response...');

  const generationOptions = {
    max_new_tokens: options.maxTokens,
    return_full_text: false,
    do_sample: options.temperature > 0,
  };
  if (options.temperature > 0) {
    generationOptions.temperature = options.temperature;
  }

  const inferenceStartedAt = performance.now();
  const rawOutput = await generator(prompt, generationOptions);
  const inferenceMs = Math.round(performance.now() - inferenceStartedAt);
  const response = normalizeGeneratedText(rawOutput, prompt);

  const result = {
    timestamp: new Date().toISOString(),
    requestedModel: options.model,
    runtimeModelSource: modelSource,
    device: options.device,
    settings: {
      temperature: options.temperature,
      maxTokens: options.maxTokens,
    },
    query,
    context: options.context?.trim() || undefined,
    prompt,
    response,
    performance: {
      modelLoadMs: loadMs,
      inferenceMs,
      totalMs: loadMs + inferenceMs,
    },
  };

  console.log('\nMODEL RESPONSE');
  console.log('==============');
  console.log(response || '[The model returned an empty response]');
  console.log('\nPERFORMANCE');
  console.log('===========');
  console.log(`Model load : ${(loadMs / 1000).toFixed(2)} s`);
  console.log(`Inference  : ${(inferenceMs / 1000).toFixed(2)} s`);
  console.log(`Total      : ${((loadMs + inferenceMs) / 1000).toFixed(2)} s`);

  if (options.output) {
    const outputPath = await saveResult(options.output, result);
    console.log(`\nSaved result: ${outputPath}`);
  }

  if (options.json) {
    console.log('\nFULL RESULT JSON');
    console.log('================');
    console.log(JSON.stringify(result, null, 2));
  }

  return result;
}

async function main() {
  try {
    const options = parseArguments(process.argv.slice(2));
    if (options.help) {
      console.log(HELP.trim());
      return;
    }
    await runModelTest(options);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\nModel test failed: ${message}`);
    console.error('\nRun "npm run test:model -- --help" for usage.');
    process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  await main();
}
