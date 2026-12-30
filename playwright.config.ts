import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  use: { browserName: process.env.WEBKIT ? 'webkit' : 'chromium', baseURL: 'http://127.0.0.1:4173', locale: 'ru-RU' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1366, height: 820 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
  },
})
