import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;

/**
 * End-to-end tests run the production build in demo mode: embedded Postgres,
 * local storage, mock AI and mock payments. No paid API is ever called.
 * Run `npm run build` first.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { executablePath },
  },
  projects: [
    { name: "mobile-safari-size", use: { ...devices["iPhone 13"], browserName: "chromium", defaultBrowserType: "chromium" } },
  ],
  webServer: {
    command: `rm -rf .data/e2e && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      APP_ENV: "development",
      APP_URL: `http://localhost:${PORT}`,
      DATABASE_URL: "pglite://.data/e2e/db",
      LOCAL_STORAGE_DIR: ".data/e2e/storage",
      STORAGE_PROVIDER: "local",
      IMAGE_PROVIDER: "mock",
      UPSCALER_PROVIDER: "mock",
      EVALUATOR_PROVIDER: "mock",
      PHOTO_VALIDATOR: "basic",
      PAYMENT_PROVIDER: "mock",
      EMAIL_PROVIDER: "console",
      JOB_RUNNER: "inline",
      ADMIN_AUTH: "password",
      ADMIN_PASSWORD: "e2e-admin-password-123",
      MAX_GENERATIONS_PER_SESSION: "3",
    },
  },
});
