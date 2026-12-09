import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: { environment: "node", include: ["test/**/*.test.ts"] },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // Next's guard package throws outside the React server build; it's a no-op for tests.
      "server-only": path.resolve(__dirname, "test/empty.ts"),
    },
  },
});
