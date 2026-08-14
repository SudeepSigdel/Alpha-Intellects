import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { build as buildWithEsbuild } from 'esbuild';
import { resolve, dirname } from 'node:path';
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
        .replaceAll('../../assets/', './assets/');
      writeFileSync(root, html);
      rmSync(dirname(nested), { recursive: true, force: true });
      console.log('[aegisweb] emitted side panel HTML at dist/sidepanel.html');
    },
  };
}

function contentScriptBundle(): Plugin {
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
        entryPoints: [entry],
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
  resolve: {
    alias: {
      '@mlc-ai/web-llm': resolve(__dirname, 'src/shims/web-llm.ts'),
    },
  },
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
