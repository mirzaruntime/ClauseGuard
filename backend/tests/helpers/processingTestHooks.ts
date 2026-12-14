/** Test-only lifecycle tracing for integration and helper tests. */
import { createRequire } from 'node:module';

interface LifecycleTrace {
  recordProcessingEvent(event: string, metadata?: Record<string, unknown>): void;
}

let lifecycleTrace: LifecycleTrace | undefined;
let lifecycleTraceLoadFailed = false;

function getLifecycleTrace(): LifecycleTrace | undefined {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1' || lifecycleTraceLoadFailed) {
    return undefined;
  }
  if (lifecycleTrace) return lifecycleTrace;

  try {
    lifecycleTrace = createRequire(__filename)(
      './lifecycleTrace.cjs',
    ) as LifecycleTrace;
  } catch {
    lifecycleTraceLoadFailed = true;
  }
  return lifecycleTrace;
}

declare global {
  var __CLAUDEGUARD_JEST_ENV_ID__: string | undefined;
  var __CLAUDEGUARD_JEST_TEST_FILE__: string | undefined;
}

export function recordLifecycleEvent(
  event: string,
  metadata?: Record<string, unknown>,
): void {
  try {
    getLifecycleTrace()?.recordProcessingEvent(event, {
      environmentId: globalThis.__CLAUDEGUARD_JEST_ENV_ID__ ?? 'unknown-environment',
      testFile: globalThis.__CLAUDEGUARD_JEST_TEST_FILE__ ?? 'unknown-test-file',
      ...metadata,
    });
  } catch {
    lifecycleTraceLoadFailed = true;
  }
}
