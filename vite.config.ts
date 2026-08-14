import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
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

function contentScriptWrapper(): Plugin {
  return {
    name: 'aegisweb-content-script-wrapper',
    closeBundle() {
      const moduleEntry = resolve('dist', 'content-script.js');
      const moduleBundle = resolve('dist', 'content-script.module.js');

      if (!existsSync(moduleEntry)) {
        console.error(`[aegisweb] expected content-script bundle not found: ${moduleEntry}`);
        return;
      }

      const moduleSource = readFileSync(moduleEntry, 'utf8');
      const wrapper = [
        'import(chrome.runtime.getURL("./content-script.module.js")).catch((error) => {',
        '  console.error("Failed to load content-script module", error);',
        '});',
        '',
      ].join('\n');

      writeFileSync(moduleBundle, moduleSource);
      writeFileSync(moduleEntry, wrapper);
      console.log('[aegisweb] emitted classic content-script wrapper at dist/content-script.js');
    },
  };
}

export default defineConfig({
  plugins: [react(), contentScriptWrapper(), extensionEntryRoot()],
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
        'content-script': resolve(__dirname, 'src/content/content-script.ts'),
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
