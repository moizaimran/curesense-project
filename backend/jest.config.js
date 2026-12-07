module.exports = {
  testEnvironment: "node",
  testMatch: ["**/tests/**/*.test.js"],
  globalSetup: "<rootDir>/tests/globalSetup.js",
  globalTeardown: "<rootDir>/tests/globalTeardown.js",
  testTimeout: 30000,
  // npm run test:coverage → summary + coverage/coverage-summary.json
  collectCoverageFrom: ["services/**/*.js", "controllers/**/*.js", "routes/**/*.js", "middleware/**/*.js", "models/**/*.js", "utils/**/*.js", "config/**/*.js", "app.js"],
  coverageReporters: ["text-summary", "json-summary"],
  // Floor just below the measured level: coverage may only go up (raise as tests are added)
  coverageThreshold: { global: { statements: 84, branches: 71, functions: 86, lines: 87 } },
  verbose: true,
};
