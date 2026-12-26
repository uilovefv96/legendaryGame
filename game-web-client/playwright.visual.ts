import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:15174';
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.visual.ts',
  outputDir: 'test-results/visual',
  workers: 1,
  timeout: 90_000,
  use: { baseURL, channel: 'chrome', deviceScaleFactor: 1 },
  webServer: {
    command: 'pnpm exec vite --host 127.0.0.1 --port 15174 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
});
