import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    globals:      true,
    environment:  "jsdom",
    setupFiles:   "./src/test-setup.js",
    include:      ["src/**/*.test.{js,jsx}"],
    css:          false,
    // npm run test:coverage → summary in the terminal + coverage/coverage-summary.json
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary"],
      include:  ["src/**/*.{js,jsx}"],
      exclude:  ["src/**/*.test.{js,jsx}", "src/__tests__/**", "src/test-*.{js,jsx}", "src/main.jsx"],
      // Floor just below the measured level: coverage may only go up (raise as tests are added)
      thresholds: { statements: 33, branches: 30, functions: 27, lines: 35 },
    },
  },
});
