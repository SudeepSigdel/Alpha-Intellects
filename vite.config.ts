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

export default defineConfig({
  plugins: [react(), extensionEntryRoot()],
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
        // D3 / main entries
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
