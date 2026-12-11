import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { isolation } from './tests/support/isolation';

const local = isolation();

export default defineConfig({
  testDir: './tests',
  timeout: 90000,
  expect: { timeout: 8000 },
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  outputDir: join(local.workspace, 'playwright-output'),
  reporter: [['./tests/support/safe-reporter.ts']],
  use: {
    baseURL: local.app,
    screenshot: 'off',
    trace: 'off',
    video: 'off',
  },
  projects: [
    { name: 'integration', testMatch: '**/integration/*.spec.ts' },
    { name: 'e2e', testMatch: '**/e2e/*.spec.ts', use: { ...devices['Desktop Chrome'] } },
    { name: 'session', testMatch: '**/session/*.spec.ts', use: { ...devices['Desktop Chrome'] } },
  ],
});
