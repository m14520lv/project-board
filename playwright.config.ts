import { defineConfig, devices } from '@playwright/test';

/** Overridable so a second checkout can run its own server alongside one already on 4173. */
const PORT = Number(process.env.PW_PORT ?? 4173);
const isCI = !!process.env.CI;

// Workers re-evaluate this file, so the run id lives in the env they inherit.
process.env.PW_RUN_ID ??= new Date().toISOString().replace(/[:.]/g, '-');

export default defineConfig({
  testDir: 'e2e',
  outputDir: `test-results/run-${process.env.PW_RUN_ID}`,
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  // Most of a test's time is spent waiting on real animations and timers, not CPU, so locally more workers than
  // Playwright's default (half the cores) finish sooner. CI stays at 2 per job (D-106).
  workers: isCI ? 2 : '80%',
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}{ext}',
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.0002, animations: 'disabled', caret: 'hide' },
  },
  use: {
    baseURL: `http://localhost:${PORT}/project-board/`,
    timezoneId: 'America/Los_Angeles',
    locale: 'en-US',
    trace: 'retain-on-failure',
    video: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/project-board/`,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
});
