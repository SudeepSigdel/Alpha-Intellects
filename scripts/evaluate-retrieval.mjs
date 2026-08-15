#!/usr/bin/env node
/* global console, process */

import { statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ts from 'typescript';

const repoRoot = process.cwd();
const entrySourcePath = resolve(repoRoot, 'src/content/retrieval-evaluation-command.ts');

function isLocalSpecifier(specifier) {
  return specifier.startsWith('.') || specifier.startsWith('/');
}

function resolveSourceModuleSync(specifier, importerPath) {
  const cacheKey = `${importerPath}::${specifier}`;
  if (resolveSourceModuleSync.cache.has(cacheKey)) {
    return resolveSourceModuleSync.cache.get(cacheKey);
  }

  const basePath = resolve(dirname(importerPath), specifier);
  const candidates = [];

  if (extname(basePath)) {
    candidates.push(basePath);
  } else {
    candidates.push(
      `${basePath}.ts`,
      `${basePath}.tsx`,
      `${basePath}.mts`,
      `${basePath}.cts`,
      `${basePath}.js`,
      `${basePath}.mjs`,
      `${basePath}.cjs`,
      join(basePath, 'index.ts'),
      join(basePath, 'index.tsx'),
      join(basePath, 'index.mts'),
      join(basePath, 'index.cts'),
      join(basePath, 'index.js'),
      join(basePath, 'index.mjs'),
      join(basePath, 'index.cjs'),
    );
  }

  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) {
        resolveSourceModuleSync.cache.set(cacheKey, candidate);
        return candidate;
      }
    } catch {
      // Keep searching.
    }
  }

  throw new Error(`Could not resolve "${specifier}" from "${importerPath}"`);
}

resolveSourceModuleSync.cache = new Map();

function collectDependencies(sourcePath, sourceText) {
  const sourceFile = ts.createSourceFile(sourcePath, sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const dependencies = [];

  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      && node.moduleSpecifier
      && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      if (isLocalSpecifier(specifier)) {
        dependencies.push(specifier);
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return dependencies;
}

async function buildModuleGraph(sourcePath, moduleGraph = new Map()) {
  if (moduleGraph.has(sourcePath)) {
    return moduleGraph;
  }

  const sourceText = await readFile(sourcePath, 'utf8');
  moduleGraph.set(sourcePath, sourceText);

  for (const specifier of collectDependencies(sourcePath, sourceText)) {
    const dependencyPath = resolveSourceModuleSync(specifier, sourcePath);
    await buildModuleGraph(dependencyPath, moduleGraph);
  }

  return moduleGraph;
}

function toOutputPath(sourcePath, tempDir) {
  const relativePath = relative(repoRoot, sourcePath);
  return join(tempDir, relativePath).replace(/\.(ts|tsx|mts|cts|js|mjs|cjs)$/i, '.mjs');
}

function toImportSpecifier(fromOutputPath, toOutputPath) {
  let specifier = relative(dirname(fromOutputPath), toOutputPath).replace(/\\/g, '/');
  if (!specifier.startsWith('.')) {
    specifier = `./${specifier}`;
  }
  return specifier;
}

function rewriteLocalImports(sourcePath, sourceText, outputPath, outputMap) {
  const sourceFile = ts.createSourceFile(sourcePath, sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const replacements = [];

  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      && node.moduleSpecifier
      && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      if (isLocalSpecifier(specifier)) {
        const dependencyPath = resolveSourceModuleSync(specifier, sourcePath);
        const dependencyOutputPath = outputMap.get(dependencyPath);
        if (!dependencyOutputPath) {
          throw new Error(`Missing output path for "${dependencyPath}"`);
        }
        const newSpecifier = toImportSpecifier(outputPath, dependencyOutputPath);
        replacements.push({
          start: node.moduleSpecifier.getStart(sourceFile),
          end: node.moduleSpecifier.getEnd(),
          text: `'${newSpecifier}'`,
        });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);

  let rewritten = sourceText;
  for (const replacement of replacements.sort((left, right) => right.start - left.start)) {
    rewritten = `${rewritten.slice(0, replacement.start)}${replacement.text}${rewritten.slice(replacement.end)}`;
  }

  return rewritten;
}

function transpileToMjs(sourcePath, sourceText, outputPath, outputMap) {
  const rewrittenSource = rewriteLocalImports(sourcePath, sourceText, outputPath, outputMap);
  return ts.transpileModule(rewrittenSource, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      sourceMap: false,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      isolatedModules: true,
      resolveJsonModule: true,
    },
    fileName: sourcePath,
  }).outputText;
}

async function prepareBundle(tempDir) {
  const moduleGraph = await buildModuleGraph(entrySourcePath);
  const outputMap = new Map();

  for (const sourcePath of moduleGraph.keys()) {
    outputMap.set(sourcePath, toOutputPath(sourcePath, tempDir));
  }

  for (const [sourcePath, sourceText] of moduleGraph.entries()) {
    const outputPath = outputMap.get(sourcePath);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, transpileToMjs(sourcePath, sourceText, outputPath, outputMap), 'utf8');
  }

  return outputMap.get(entrySourcePath);
}

async function run() {
  const tempRoot = join(repoRoot, '.tmp');
  await mkdir(tempRoot, { recursive: true });
  const tempDir = await mkdtemp(join(tempRoot, 'aegis-retrieval-eval-'));

  try {
    const entryOutputPath = await prepareBundle(tempDir);
    const commandModule = await import(pathToFileURL(entryOutputPath).href);
    if (typeof commandModule.main !== 'function') {
      throw new Error('Retrieval evaluation command bundle did not export main().');
    }

    await commandModule.main(process.argv.slice(2), process.env);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

run().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Retrieval evaluation failed: ${message}`);
  process.exitCode = 1;
});
