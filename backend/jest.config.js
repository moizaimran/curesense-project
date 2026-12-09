module.exports = {
  testEnvironment: "node",
  testMatch: ["**/tests/**/*.test.js"],
  globalSetup: "<rootDir>/tests/globalSetup.js",
  globalTeardown: "<rootDir>/tests/globalTeardown.js",
  testTimeout: 30000,
  // Reporters: default console output + JUnit XML for GitHub Actions artifact
  reporters: ["default", ["jest-junit", { outputDirectory: ".", outputName: "junit.xml", classNameTemplate: "{classname}", titleTemplate: "{title}" }]],
  collectCoverageFrom: ["services/**/*.js", "controllers/**/*.js", "routes/**/*.js", "middleware/**/*.js", "models/**/*.js", "utils/**/*.js", "config/**/*.js", "app.js"],
  // html: downloadable coverage report artifact; json-summary: used by coverage-summary.js
  coverageReporters: ["text-summary", "json-summary", "html"],
  // Floor just below the measured level: coverage may only go up (raise as tests are added)
  coverageThreshold: { global: { statements: 83, branches: 70, functions: 85, lines: 86 } },
  verbose: true,
};
