/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  setupFiles: [
    '<rootDir>/tests/helpers/setupEnv.ts',
    '<rootDir>/tests/helpers/testNetworkGuard.ts',
  ],
  globalSetup: '<rootDir>/tests/helpers/verifyTestRun.cjs',
  clearMocks: true,
  restoreMocks: true,
  testTimeout: 20000,
  collectCoverageFrom: ['src/**/*.ts', '!src/server.ts', '!src/types/**'],
};
