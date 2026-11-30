import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/ui',
  timeout: 60_000,
  expect: {
    timeout: 10_000
  },
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3010',
    channel: 'chromium',
    viewport: { width: 1600, height: 900 },
    trace: 'on-first-retry'
  },
  webServer: {
    command: 'npm run dev:demo:ci',
    url: 'http://127.0.0.1:3010',
    reuseExistingServer: true,
    timeout: 120_000
  }
})
