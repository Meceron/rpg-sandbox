// Browser tests (Playwright): a real server with the demo adventure, a real browser, the real client build.
//   npm run test:browser          builds the client, then runs the suite (locally in your installed Chrome; CI installs Chromium)
//   PW_CHANNEL=msedge npm run test:browser          another installed browser;  PW_CHANNEL=chromium: the one Playwright downloaded
//   npx playwright show-report browser/report        after a failure: screenshots and traces
import { defineConfig } from '@playwright/test';

const channel = process.env.PW_CHANNEL ?? (process.env.CI ? 'chromium' : 'chrome');

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  globalSetup: './global-setup.ts',
  // one server and one seeded adventure are shared: the tests run one after the other, each with accounts of its own
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { outputFolder: 'report', open: 'never' }]] : [['list']],
  outputDir: 'test-results',
  use: {
    ...(channel === 'chromium' ? {} : { channel }),
    headless: true,
    // the isometric view draws with WebGL: without a graphics card the processor does it
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    viewport: { width: 1400, height: 900 },
    locale: 'hu-HU',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
