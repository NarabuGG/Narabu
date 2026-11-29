// Tests de Narabu : le site est servi en local, la vraie base Firebase est bloquée (aucune écriture réelle).
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.mjs/,
  timeout: 60_000,
  retries: 1,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:8899', timezoneId: 'Europe/Paris', locale: 'fr-FR' },
  webServer: { command: 'python3 -m http.server 8899 --directory ..', url: 'http://127.0.0.1:8899/carte.html', reuseExistingServer: true, stdout: 'ignore', stderr: 'ignore' },
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'ordinateur', use: { viewport: { width: 1440, height: 900 } } },
  ],
});
