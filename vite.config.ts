import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { build as buildWithEsbuild } from 'esbuild';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function extensionEntryRoot(): Plugin {
  return {
    name: 'aegisweb-extension-entry-root',
    closeBundle() {
      const nested = resolve('dist', 'src', 'sidepanel', 'index.html');
      const root = resolve('dist', 'sidepanel.html');
      if (!existsSync(nested)) {
        console.error(`[aegisweb] expected HTML entry not found: ${nested}`);
        return;
      }
      const html = readFileSync(nested, 'utf8')
        .replaceAll('../../sidepanel.js', './sidepanel.js')
        .replaceAll('../../assets/', './assets/')
        .replace(/^\s*<link rel="modulepreload"[^>]*>\r?\n?/gm, '');
      writeFileSync(root, html);
      rmSync(dirname(nested), { recursive: true, force: true });
      console.log('[aegisweb] emitted side panel HTML at dist/sidepanel.html');
    },
  };
}

function contentScriptBundle(): Plugin {
  const localFileNamespace = 'aegisweb-content-script-local-file';

  return {
    name: 'aegisweb-content-script-bundle',
    async closeBundle() {
      const entry = resolve(__dirname, 'src/content/content-script.ts');
      const outfile = resolve(__dirname, 'dist/content-script.js');

      // MV3 content scripts are classic scripts, not ES modules. Bundle the
      // complete content script into one synchronous IIFE so its message
      // listener is registered before chrome.scripting.executeScript resolves.
      // This also avoids exposing module chunks through web_accessible_resources.
      await buildWithEsbuild({
        stdin: {
          contents: readFileSync(entry, 'utf8'),
          resolveDir: dirname(entry),
          sourcefile: entry,
          loader: 'ts',
        },
        plugins: [
          {
            name: 'aegisweb-content-script-local-resolver',
            setup(build) {
              build.onResolve({ filter: /^[.]{1,2}\// }, (args) => {
                const resolvedBase = resolve(args.resolveDir, args.path);
                const candidates = [
                  resolvedBase,
                  `${resolvedBase}.ts`,
                  `${resolvedBase}.tsx`,
                  `${resolvedBase}.js`,
                  `${resolvedBase}.jsx`,
                  `${resolvedBase}.mjs`,
                  `${resolvedBase}.cjs`,
                  resolve(resolvedBase, 'index.ts'),
                  resolve(resolvedBase, 'index.tsx'),
                  resolve(resolvedBase, 'index.js'),
                  resolve(resolvedBase, 'index.jsx'),
                ];

                for (const candidate of candidates) {
                  if (existsSync(candidate) && statSync(candidate).isFile()) {
                    return { path: candidate, namespace: localFileNamespace };
                  }
                }

                return {
                  errors: [
                    {
                      text: `Could not resolve ${args.path} from ${args.resolveDir}`,
                    },
                  ],
                };
              });

              build.onLoad({ filter: /.*/, namespace: localFileNamespace }, (args) => {
                const contents = readFileSync(args.path, 'utf8');
                const loader = (() => {
                  switch (extname(args.path).toLowerCase()) {
                    case '.tsx':
                      return 'tsx';
                    case '.ts':
                      return 'ts';
                    case '.jsx':
                      return 'jsx';
                    default:
                      return 'js';
                  }
                })();

                return {
                  contents,
                  loader,
                  resolveDir: dirname(args.path),
                };
              });
            },
          },
        ],
        outfile,
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: ['chrome120'],
        minify: true,
        sourcemap: false,
        legalComments: 'none',
      });

      console.log('[aegisweb] emitted synchronous classic content script at dist/content-script.js');
    },
  };
}

export default defineConfig({
  plugins: [react(), contentScriptBundle(), extensionEntryRoot()],
  base: './',
  build: {
    rollupOptions: {
      input: {
        // Preserve existing offscreen entry used by Person 1 runtime
        offscreen: resolve(__dirname, 'src/offscreen/offscreen.html'),
        sidepanel: 'src/sidepanel/index.html',
        background: 'src/background/service-worker.ts',
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]',
      },
    },
  },
});
