import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 150000,
  expect: { timeout: 20000 },
  workers: 1,
  reporter: 'line',
  use: {
    baseURL: 'http://127.0.0.1:3027',
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    channel: 'chromium',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 3027 --strictPort',
    url: 'http://127.0.0.1:3027',
    reuseExistingServer: true,
    timeout: 120000
  }
})
