import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    globals:      true,
    environment:  "jsdom",
    setupFiles:   "./src/test-setup.js",
    include:      ["src/**/*.test.{js,jsx,ts,tsx}"],
    css:          false,
    // npm run test:coverage → summary in the terminal + coverage/coverage-summary.json
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary", "html"],
      include:  ["src/**/*.{js,jsx,ts,tsx}"],
      exclude:  [
        "src/**/*.test.{js,jsx,ts,tsx}",
        "src/__tests__/**",
        "src/test-*.{js,jsx,ts,tsx}",
        "src/main.jsx",
        "src/**/*.d.ts",
      ],
      // Floor just below the measured level: coverage may only go up (raise as tests are added)
      thresholds: { statements: 35, branches: 32, functions: 29, lines: 37 },
    },
  },
});
