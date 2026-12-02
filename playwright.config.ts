import { defineConfig } from '@playwright/test';
const port=Number(process.env.E2E_PORT||3100);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('E2E_PORT inválida.');
export default defineConfig({
  testDir: './tests',
  outputDir: port === 3100 ? 'test-results' : `.local/e2e-results-${port}`,
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  expect: { timeout: 10000 },
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node scripts/e2e-server.mjs',
    url: `http://127.0.0.1:${port}/api/health`,
    timeout: 60000,
    reuseExistingServer: false,
  },
});
