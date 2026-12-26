import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    channel: 'chrome',
    baseURL: 'http://127.0.0.1:15173',
    trace: 'retain-on-failure',
  },
  // 独立启动内存服，端口冲突时直接失败，避免连入正在开发的场景。
  webServer: [
    {
      command: 'mvn -B -ntp -f ../game-server/game-server-bootstrap/pom.xml exec:java',
      port: 19001,
      timeout: 120_000,
      env: {
        GAME_SERVER_PORT: '19000',
        GAME_WS_PORT: '19001',
        GAME_METRICS_PORT: '19091',
        GAME_MYSQL_ENABLED: 'false',
        GAME_REDIS_ENABLED: 'false',
      },
    },
    {
      command: 'pnpm exec vite --host 127.0.0.1 --port 15173 --strictPort',
      url: 'http://127.0.0.1:15173',
    },
  ],
});
