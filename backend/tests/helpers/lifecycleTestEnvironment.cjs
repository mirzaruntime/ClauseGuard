'use strict';

const path = require('node:path');
const NodeEnvironment = require('jest-environment-node').TestEnvironment;
const lifecycleTrace = require('./lifecycleTrace.cjs');

function recordSafely(callback) {
  try {
    callback();
  } catch {
    // Lifecycle diagnostics must not interfere with Jest environment cleanup.
  }
}

class LifecycleTestEnvironment extends NodeEnvironment {
  constructor(config, context) {
    super(config, context);
    this.lifecycleEnvironmentId = `jest-env-${process.pid}-${require('node:crypto').randomUUID()}`;
    this.global.__CLAUDEGUARD_JEST_ENV_ID__ = this.lifecycleEnvironmentId;
    this.global.__CLAUDEGUARD_JEST_TEST_FILE__ = path.basename(context.testPath);
    recordSafely(() =>
      lifecycleTrace.registerEnvironment(
        this.lifecycleEnvironmentId,
        path.basename(context.testPath),
      ),
    );
  }

  async teardown() {
    recordSafely(() =>
      lifecycleTrace.recordEnvironmentTeardownStarted(this.lifecycleEnvironmentId),
    );
    try {
      await super.teardown();
    } finally {
      recordSafely(() =>
        lifecycleTrace.recordEnvironmentTeardownCompleted(this.lifecycleEnvironmentId),
      );
    }
  }
}

module.exports = LifecycleTestEnvironment;
