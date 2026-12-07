import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// Full-system browser tests: the REAL backend (with an in-memory MongoDB and
// seeded data, see backend/scripts/e2e-system-server.js) + the real web app.
// Separate ports (API 5055, web 5174) so it never collides with dev servers.
//   npx playwright test -c playwright.system.config.ts

export const SEED_FILE = fileURLToPath(new URL('./e2e-system/.seed.json', import.meta.url));

export default defineConfig({
  testDir: './e2e-system',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:5174', trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Run from backend/ so the in-memory MongoDB reuses the backend's binary cache
      command: 'node scripts/e2e-system-server.js',
      cwd: '../backend',
      url: 'http://localhost:5055/health',
      env: { PORT: '5055', E2E_SEED_FILE: SEED_FILE, FRONTEND_URL: 'http://localhost:5174' },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: 'npx vite --port 5174 --strictPort',
      url: 'http://localhost:5174',
      env: { VITE_API_URL: 'http://localhost:5055' },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
