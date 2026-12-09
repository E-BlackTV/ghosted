import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.live.spec.ts',
  workers: 1,
  timeout: 90_000,
})
