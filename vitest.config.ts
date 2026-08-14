import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));

export default defineConfig({
  resolve: {
    alias: {
      '@mlc-ai/web-llm': resolve(__dirname, 'src/shims/web-llm.ts'),
    },
  },
  test: {
    environment: 'node',
    hookTimeout: 30000,
    testTimeout: 30000,
  },
});
