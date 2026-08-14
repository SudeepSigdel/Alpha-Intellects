import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

function extensionEntryRoot(): Plugin {
  return {
    name: 'aegisweb-extension-entry-root',
    // Vite emits the HTML entry under dist/src/sidepanel/index.html. The MV3
    // manifest references sidepanel.html at the dist root, so rewrite the
    // two-level-deep relative asset paths, emit it at the root, and remove
    // the nested duplicate.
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
  build: {
    rollupOptions: {
      input: {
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
