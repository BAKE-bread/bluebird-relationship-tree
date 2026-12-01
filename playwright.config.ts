import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  outputDir: `./test-results/${new Date().toISOString().replace(/[:.]/g, '-')}`,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 9000 },
  use: { timezoneId: 'Asia/Tokyo', channel: 'chromium', viewport: { width: 1440, height: 940 } },
})
