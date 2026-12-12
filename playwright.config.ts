import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 3100;
// Every run starts from an empty save file.
const dataDir = mkdtempSync(join(tmpdir(), 'hex-e2e-'));

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Locally use the installed Chrome; CI installs Playwright's Chromium.
    channel: process.env.CI ? undefined : 'chrome',
    viewport: { width: 1280, height: 800 },
    // The site picks its language from the browser; tests read the English texts.
    locale: 'en-US',
    trace: 'retain-on-failure',
    actionTimeout: 10_000,
  },
  webServer: {
    // The server serves the built client, so build first.
    command: `npm run build && npx tsx apps/server/src/index.ts --port ${PORT}`,
    url: `http://localhost:${PORT}/api/modes`,
    // Short seat hold so the disconnect-vote test doesn't wait 5 minutes; quick bots.
    env: { DATA_DIR: dataDir, SEAT_HOLD_MS: '4000', VOTE_MS: '30000', BOT_DELAY_MS: '100' },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
