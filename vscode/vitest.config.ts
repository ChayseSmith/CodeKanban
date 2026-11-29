import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    alias: { vscode: fileURLToPath(new URL('./src/tests/vscodeMock.ts', import.meta.url)) },
    globals: true,
    environment: 'node',
  },
});
