import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: { TZ: 'America/Los_Angeles' },
    // src/logic is pure and resets its one piece of module state (the date parser) after each test, so its files share
    // workers. Everything else (the stores and the demo seed) keeps a fresh module registry per file.
    projects: [
      { extends: true, test: { name: 'logic', include: ['src/logic/**/*.test.ts'], isolate: false } },
      { extends: true, test: { name: 'app', include: ['src/**/*.test.ts'], exclude: [...configDefaults.exclude, 'src/logic/**'] } },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/logic/**/*.ts'],
      exclude: ['src/logic/**/*.test.ts'],
      reporter: ['text', 'html'],
      thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
    },
  },
});
