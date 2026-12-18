import { defineConfig, devices } from '@playwright/test'

// Started only by scripts/bff_e2e.py; never reuse the developer's API/database.
export default defineConfig({
  testDir: './auth-e2e', workers: 1, fullyParallel: false, retries: 0,
  reporter: process.env.MAGNUM_CI_REPORT_DIR
    ? [['./ci/reporter.ts', { authenticatedTimings: true }]]
    : [['list'], ['./auth-e2e/screenshot-reporter.ts']],
  forbidOnly: Boolean(process.env.CI),
  use: {
    ...devices['Desktop Chrome'], baseURL: 'http://localhost:5174',
    trace: 'off', screenshot: 'off', video: 'off',
  },
})
