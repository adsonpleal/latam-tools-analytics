import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        // Runs inside workerd against a real local D1, with the same migrations production gets.
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: "./wrangler.jsonc" },
            miniflare: {
              bindings: {
                MIGRATIONS: await readD1Migrations("./migrations"),
                AGENT_TOKEN: "test-token-0123456789abcdef0123456789",
                ADMIN_EMAIL: "owner@example.com",
                ALLOW_LOCALHOST: "0",
              },
            },
          })),
        ],
        test: { name: "worker", include: ["test/worker/**/*.spec.ts"], setupFiles: ["./test/worker/setup.ts"] },
      },
      {
        // The built lt.js, the way a site loads it, inside a DOM.
        test: { name: "tracker", environment: "node", include: ["test/tracker/**/*.spec.ts"] },
      },
    ],
  },
});
