/**
 * The accessibility sweep, run on demand: `bun run test:accessibility`. Kept out
 * of the browser suite; see docs/testing.md.
 */
import { defineConfig } from '@playwright/test'
import suite from './playwright.config'

export default defineConfig({
  ...suite,
  testMatch: '*.sweep.ts',
  retries: 0,
  maxFailures: 0,
  outputDir: '../../output/accessibility-results',
  reporter: [
    ['list'],
    ['html', { outputFolder: '../../output/accessibility-report', open: 'never' }],
  ],
})
