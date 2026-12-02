import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "integration",
    include: ["**/*.integration.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**"],
    environment: "node",
    globals: false,
    // Integration tests run serially to avoid Testcontainers port conflicts
    pool: "forks",
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
    // Allow long-running Testcontainers setups
    testTimeout: 120_000,
    hookTimeout: 60_000,
  },
});
