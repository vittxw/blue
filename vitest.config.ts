import { defineConfig } from 'vitest/config';

// Testes rodam no Node, sem o plugin da Cloudflare.
export default defineConfig({
  test: { include: ['testes/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});
