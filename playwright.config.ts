import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testIgnore: '**/*.live.spec.ts',
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'iphone-17-pro-webkit',
      use: {
        ...devices['iPhone 16 Pro'],
        viewport: { width: 402, height: 874 },
        screen: { width: 402, height: 874 },
      },
    },
    {
      name: 'nothing-phone-3a-chromium',
      use: {
        ...devices['Pixel 7'],
        channel: 'chrome',
        viewport: { width: 393, height: 870 },
        screen: { width: 393, height: 870 },
      },
    },
  ],
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
})
