const base = require('./jest.config');

module.exports = {
  ...base,
  testEnvironment: '<rootDir>/tests/helpers/lifecycleTestEnvironment.cjs',
  testMatch: ['<rootDir>/tests/integration/**/*.test.ts'],
};
