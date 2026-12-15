// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.{ts,mjs}"],
    globalSetup: ["tests/global-setup.ts"],
    environment: "node",
    passWithNoTests: false,
  },
});
