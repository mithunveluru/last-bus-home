import { defineConfig, devices } from '@playwright/test';

export const REAL = 'http://127.0.0.1:4173';
export const TOY = 'http://127.0.0.1:4174';

export default defineConfig({
  testDir: 'e2e',
  outputDir: './test-results',
  fullyParallel: true,
  // Each browser draws the map in software on several cores. With three, pages stood still for seconds.
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
    baseURL: REAL,
    trace: 'retain-on-failure',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: [
    { command: 'node tools/serve.ts 4173', url: REAL },
    { command: 'node tools/serve.ts 4174 ../build/toy-data', url: TOY },
  ],
});
