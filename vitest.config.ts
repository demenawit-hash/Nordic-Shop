import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: "forks",
    env: {
      APP_ENV: "test",
      DATABASE_URL: "pglite://memory",
      STORAGE_PROVIDER: "local",
      IMAGE_PROVIDER: "mock",
      UPSCALER_PROVIDER: "mock",
      EVALUATOR_PROVIDER: "mock",
      PHOTO_VALIDATOR: "basic",
      PAYMENT_PROVIDER: "mock",
      EMAIL_PROVIDER: "console",
      JOB_RUNNER: "inline",
    },
  },
});
