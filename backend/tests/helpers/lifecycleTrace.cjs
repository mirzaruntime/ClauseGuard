'use strict';

const traceStateKey = '__clauseguardPdfLifecycleTrace__';
const traceState = process[traceStateKey] || {
  processInstanceId: `node-${process.pid}-${require('node:crypto').randomUUID()}`,
  sequence: 0,
  attempts: new Map(),
  environments: new Map(),
  runtimeIds: new WeakMap(),
  runtimeStates: new Map(),
  runtimeByEnvironmentId: new Map(),
  vmScriptOwners: new WeakMap(),
  sourceTextModuleOwners: new WeakMap(),
  referrerIds: new WeakMap(),
  callbackStates: new Map(),
};
process[traceStateKey] = traceState;

function nextId(prefix) {
  traceState.sequence += 1;
  return `${prefix}-${process.pid}-${traceState.sequence}`;
}

function writeEvent(event, metadata = {}) {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1') return;

  try {
    process.stderr.write(`${JSON.stringify({
      source: 'clauseguard-pdf-lifecycle',
      event,
      nodeProcessId: traceState.processInstanceId,
      pid: process.pid,
      timestampNs: process.hrtime.bigint().toString(),
      ...metadata,
    })}\n`);
  } catch {
    // Diagnostic output must not change processing or import behavior.
  }
}

function uniqueProcessingIds(processingIds) {
  return [...new Set((processingIds || []).filter((id) => typeof id === 'string'))];
}

function runtimeIdFor(runtime) {
  if ((typeof runtime !== 'object' && typeof runtime !== 'function') || runtime === null) {
    return null;
  }

  let runtimeId = traceState.runtimeIds.get(runtime);
  if (!runtimeId) {
    runtimeId = nextId('jest-runtime');
    traceState.runtimeIds.set(runtime, runtimeId);
    traceState.runtimeStates.set(runtimeId, {
      activeCallbackCount: 0,
      teardownStarted: false,
      teardownCompleted: false,
    });
  }
  return runtimeId;
}

function runtimeStateFor(runtimeId) {
  if (!runtimeId) return undefined;
  return traceState.runtimeStates.get(runtimeId);
}

function associateRuntimeWithEnvironment(runtimeId, environmentId) {
  if (!runtimeId || typeof environmentId !== 'string' || environmentId.length === 0) return;
  traceState.runtimeByEnvironmentId.set(environmentId, runtimeId);
  const runtimeState = runtimeStateFor(runtimeId);
  if (runtimeState) runtimeState.environmentId = environmentId;
}

function sanitizedSpecifier(specifier) {
  if (typeof specifier !== 'string') return null;
  if (/^data:/i.test(specifier)) {
    const mediaType = specifier.slice(5).split(',', 1)[0].split(';', 1)[0] || 'unknown';
    return `data:${mediaType};[redacted]`;
  }
  if (/^file:/i.test(specifier)) {
    try {
      const basename = new URL(specifier).pathname.split('/').pop() || 'unknown';
      return `file:///${basename}`;
    } catch {
      return 'file:[unparseable]';
    }
  }
  return specifier;
}

function registerEnvironment(environmentId, testFile) {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1') return;

  traceState.environments.set(environmentId, {
    testFile,
    teardownStarted: false,
    teardownCompleted: false,
  });
  writeEvent('jest.environment.created', { environmentId, testFile });
}

function registerVmScript(script, runtime, { environmentId, testFile, filename }) {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1') return;
  if (!script || (typeof script !== 'object' && typeof script !== 'function')) return;

  const runtimeId = runtimeIdFor(runtime);
  const scriptId = nextId('vm-script');
  const owner = {
    scriptId,
    runtimeId,
    environmentId: typeof environmentId === 'string' ? environmentId : null,
    testFile: typeof testFile === 'string' ? testFile : null,
    filename: typeof filename === 'string' ? filename : null,
  };
  traceState.vmScriptOwners.set(script, owner);
  traceState.referrerIds.set(script, scriptId);
  associateRuntimeWithEnvironment(runtimeId, owner.environmentId);
}

function registerSourceTextModule(module, runtime, {
  environmentId,
  testFile,
  identifier,
}) {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1') return;
  if (!module || (typeof module !== 'object' && typeof module !== 'function')) return;

  const runtimeId = runtimeIdFor(runtime);
  const moduleId = nextId('vm-module');
  const owner = {
    moduleId,
    runtimeId,
    environmentId: typeof environmentId === 'string' ? environmentId : null,
    testFile: typeof testFile === 'string' ? testFile : null,
    identifier: typeof identifier === 'string' ? identifier : null,
  };
  traceState.sourceTextModuleOwners.set(module, owner);
  traceState.referrerIds.set(module, moduleId);
  associateRuntimeWithEnvironment(runtimeId, owner.environmentId);
}

function referrerOwnerFor(referrerType, referrer) {
  if (!referrer || (typeof referrer !== 'object' && typeof referrer !== 'function')) {
    return undefined;
  }
  if (referrerType === 'vm.Script') return traceState.vmScriptOwners.get(referrer);
  if (referrerType === 'SourceTextModule') {
    return traceState.sourceTextModuleOwners.get(referrer);
  }
  return undefined;
}

function callbackEntered({
  callbackPath,
  runtime,
  environmentId,
  referrerType,
  referrer,
  specifier,
}) {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1') return null;

  const callbackId = nextId('jest-import-callback');
  const runtimeId = runtimeIdFor(runtime);
  const runtimeState = runtimeStateFor(runtimeId);

  const owner = referrerOwnerFor(referrerType, referrer);
  let referrerId = null;
  if (referrer && (typeof referrer === 'object' || typeof referrer === 'function')) {
    referrerId = traceState.referrerIds.get(referrer);
    if (!referrerId) {
      referrerId = nextId('vm-referrer');
      traceState.referrerIds.set(referrer, referrerId);
    }
  }
  const runtimeEnvironmentId = environmentId ?? runtimeState?.environmentId ?? null;
  const environment = traceState.environments.get(runtimeEnvironmentId);
  const callbackSpecifier = sanitizedSpecifier(specifier);
  const previousActiveCallbackCount = runtimeState?.activeCallbackCount;
  const nextActiveCallbackCount = runtimeState
    ? previousActiveCallbackCount + 1
    : null;
  const callbackState = {
    runtimeId,
    environmentId: runtimeEnvironmentId,
    callbackPath,
    referrerId,
    specifier: callbackSpecifier,
  };
  const entryMetadata = {
    callbackId,
    callbackPath,
    runtimeId,
    environmentId: runtimeEnvironmentId,
    runtimeIsTornDown: Boolean(runtime?.isTornDown),
    runtimeTeardownStarted: runtimeState?.teardownStarted ?? null,
    runtimeTeardownCompleted: runtimeState?.teardownCompleted ?? null,
    environmentTeardownStarted: environment?.teardownStarted ?? null,
    environmentTeardownCompleted: environment?.teardownCompleted ?? null,
    contextAvailable: contextAvailability(runtime),
    specifier: callbackSpecifier,
    referrerType,
    referrerId,
    referrerOwnerRuntimeId: owner?.runtimeId ?? null,
    referrerOwnerEnvironmentId: owner?.environmentId ?? null,
    referrerIdentityStatus: !referrer
      ? 'missing-referrer'
      : !owner
        ? 'unknown-unregistered-referrer'
        : owner.runtimeId === runtimeId
          ? 'matching-runtime-and-referrer-owner'
          : 'different-runtime-and-referrer-owner',
    referrerMetadata: owner
      ? {
          testFile: owner.testFile,
          name: owner.filename
            ? require('node:path').basename(owner.filename)
            : owner.identifier
              ? require('node:path').basename(owner.identifier)
              : null,
        }
      : null,
    activeCallbackCount: nextActiveCallbackCount,
  };

  try {
    traceState.callbackStates.set(callbackId, callbackState);
    if (runtimeState) runtimeState.activeCallbackCount = nextActiveCallbackCount;
  } catch (error) {
    try {
      traceState.callbackStates.delete(callbackId);
      if (runtimeState) {
        runtimeState.activeCallbackCount = previousActiveCallbackCount;
      }
    } catch {
      // Registration rollback must not affect the original import callback.
    }
    throw error;
  }
  try {
    writeEvent('jest.dynamic_import.callback.entered', entryMetadata);
  } catch {
    // Entry diagnostics must not affect the original import callback.
  }
  return callbackId;
}

function contextAvailability(runtime) {
  try {
    return Boolean(runtime?._environment?.getVmContext?.());
  } catch {
    return null;
  }
}

function callbackSettled(callbackId, outcome, error) {
  try {
    const callbackState = releaseCallbackState(callbackId);
    if (!callbackState) return;
    const runtimeState = runtimeStateFor(callbackState.runtimeId);
    const environment = traceState.environments.get(callbackState.environmentId);
    writeEvent('jest.dynamic_import.callback.settled', {
      callbackId,
      callbackPath: callbackState.callbackPath,
      runtimeId: callbackState.runtimeId,
      environmentId: callbackState.environmentId,
      referrerId: callbackState.referrerId,
      specifier: callbackState.specifier,
      outcome,
      activeCallbackCount: runtimeState?.activeCallbackCount ?? null,
      runtimeTeardownStarted: runtimeState?.teardownStarted ?? null,
      runtimeTeardownCompleted: runtimeState?.teardownCompleted ?? null,
      environmentTeardownStarted: environment?.teardownStarted ?? null,
      environmentTeardownCompleted: environment?.teardownCompleted ?? null,
      ...sanitizedErrorMetadata(error),
    });
  } catch {
    // Diagnostic settlement must not affect the callback's original promise.
  }
}

function releaseCallbackState(callbackId) {
  const callbackState = traceState.callbackStates.get(callbackId);
  if (!callbackState) return null;

  traceState.callbackStates.delete(callbackId);
  const runtimeState = runtimeStateFor(callbackState.runtimeId);
  if (runtimeState) {
    runtimeState.activeCallbackCount = Math.max(0, runtimeState.activeCallbackCount - 1);
  }
  return callbackState;
}

function sanitizedErrorMetadata(error) {
  if (!error) {
    return {
      errorName: null,
      errorCode: null,
      errorClassification: null,
    };
  }

  const name = typeof error.name === 'string' ? error.name : null;
  const code =
    typeof error.code === 'string' && /^[A-Z0-9_.-]{1,64}$/.test(error.code)
      ? error.code
      : null;
  return {
    errorName: name,
    errorCode: code,
    errorClassification:
      error.message === 'Test environment has been torn down'
        ? 'jest_environment_torn_down'
        : 'other',
  };
}

function observeDynamicImportCallback(metadata, invokeCallback) {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1') {
    return invokeCallback();
  }

  let callbackId = null;
  try {
    callbackId = callbackEntered(metadata);
  } catch {
    // Entry diagnostics must not change import behavior.
  }

  const callbackPromise = invokeCallback();
  if (callbackId) {
    try {
      callbackPromise.then(
        () => callbackSettled(callbackId, 'fulfilled'),
        (error) => callbackSettled(callbackId, 'rejected', error),
      );
    } catch {
      try {
        releaseCallbackState(callbackId);
      } catch {
        // Observer cleanup must not affect the original callback promise.
      }
    }
  }
  return callbackPromise;
}

function recordRuntimeTeardown(runtime, phase) {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1') return;

  const runtimeId = runtimeIdFor(runtime);
  const runtimeState = runtimeStateFor(runtimeId);
  if (runtimeState) {
    if (phase === 'started') runtimeState.teardownStarted = true;
    if (phase === 'completed') runtimeState.teardownCompleted = true;
  }
  writeEvent(`jest.runtime.teardown.${phase}`, {
    runtimeId,
    environmentId: runtimeState?.environmentId ?? null,
    runtimeIsTornDown: Boolean(runtime?.isTornDown),
    activeCallbackCount: runtimeState?.activeCallbackCount ?? null,
  });
}

function recordEnvironmentTeardownStarted(environmentId) {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1') return;

  const environment = traceState.environments.get(environmentId);
  if (environment) environment.teardownStarted = true;

  const pendingAttempts = [...traceState.attempts.values()]
    .filter((attempt) => attempt.environmentId === environmentId && !attempt.outcome)
    .map((attempt) => ({
      importAttemptId: attempt.importAttemptId,
      processingIds: [...attempt.processingIds],
      phase: attempt.phase,
    }));

  const runtimeId = traceState.runtimeByEnvironmentId.get(environmentId) ?? null;
  const runtimeState = runtimeStateFor(runtimeId);
  writeEvent('jest.environment.teardown.started', {
    environmentId,
    runtimeId,
    activeCallbackCount: runtimeState?.activeCallbackCount ?? null,
    pendingAttempts,
  });
}

function recordEnvironmentTeardownCompleted(environmentId) {
  if (process.env.CLAUDEGUARD_PDF_LIFECYCLE_TRACE !== '1') return;

  const environment = traceState.environments.get(environmentId);
  if (environment) environment.teardownCompleted = true;
  const runtimeId = traceState.runtimeByEnvironmentId.get(environmentId) ?? null;
  const runtimeState = runtimeStateFor(runtimeId);
  writeEvent('jest.environment.teardown.completed', {
    environmentId,
    runtimeId,
    activeCallbackCount: runtimeState?.activeCallbackCount ?? null,
  });
}

function createProcessingId() {
  return nextId('processing');
}

function registerImportAttempt(environmentId, processingIds, specifier, initiatorFile) {
  const importAttemptId = nextId('pdfjs-import');
  const attempt = {
    importAttemptId,
    environmentId,
    runtimeId: traceState.runtimeByEnvironmentId.get(environmentId) ?? null,
    specifier,
    initiatorFile,
    processingIds: new Set(uniqueProcessingIds(processingIds)),
    phase: 'requested',
    outcome: null,
  };
  traceState.attempts.set(importAttemptId, attempt);
  writeEvent('pdfjs.import.requested', {
    environmentId,
    testFile: traceState.environments.get(environmentId)?.testFile ?? 'unknown-test-file',
    importAttemptId,
    processingIds: [...attempt.processingIds],
  });
  return importAttemptId;
}

function markNativeImportExpressionInvoked(importAttemptId) {
  const attempt = traceState.attempts.get(importAttemptId);
  if (!attempt) return;

  attempt.phase = 'native-import-expression-invoked';
  writeEvent('pdfjs.native_import.expression_invoked', {
    environmentId: attempt.environmentId,
    importAttemptId,
    processingIds: [...attempt.processingIds],
  });
}

function nativeImportCallbackEntered({
  referencingScript,
  runtime,
  environmentId,
  contextAvailable,
  specifier,
}) {
  const callbackRuntimeId = runtimeIdFor(runtime);
  const scriptOwner =
    referencingScript &&
    (typeof referencingScript === 'object' || typeof referencingScript === 'function')
      ? traceState.vmScriptOwners.get(referencingScript)
      : undefined;
  const scriptOwnershipLookupResult = !referencingScript
    ? 'missing-script'
    : !scriptOwner
      ? 'unknown-unregistered-script'
      : scriptOwner.runtimeId === callbackRuntimeId
        ? 'matching-runtime-and-script-owner'
        : 'different-runtime-and-script-owner';
  const candidates = [...traceState.attempts.values()].filter((attempt) =>
    attempt.environmentId === environmentId &&
    attempt.runtimeId === callbackRuntimeId &&
    attempt.specifier === specifier &&
    !attempt.outcome
  );
  const environment = traceState.environments.get(environmentId);
  const callbackEntryTimestampNs = process.hrtime.bigint().toString();

  writeEvent('jest.import_module_dynamically.entered', {
    callbackEntryTimestampNs,
    environmentId,
    testFile: environment?.testFile ?? 'unknown-test-file',
    callbackRuntimeId,
    callbackEnvironmentTeardownStarted: environment?.teardownStarted ?? null,
    callbackEnvironmentTeardownCompleted: environment?.teardownCompleted ?? null,
    scriptOwnershipLookupResult,
    referencingScriptOwner: scriptOwner
      ? {
          scriptId: scriptOwner.scriptId,
          runtimeId: scriptOwner.runtimeId,
          environmentId: scriptOwner.environmentId,
          testFile: scriptOwner.testFile,
          filename: scriptOwner.filename
            ? require('node:path').basename(scriptOwner.filename)
            : null,
          environmentTeardownStarted:
            traceState.environments.get(scriptOwner.environmentId)?.teardownStarted ?? null,
          environmentTeardownCompleted:
            traceState.environments.get(scriptOwner.environmentId)?.teardownCompleted ?? null,
        }
      : null,
    importAttemptId: null,
    processingIds: [],
    candidates: candidates.map((attempt) => ({
      importAttemptId: attempt.importAttemptId,
      processingIds: [...attempt.processingIds],
    })),
    correlationStatus:
      candidates.length === 1
        ? 'single-candidate-unverified'
        : candidates.length > 1
          ? 'ambiguous'
          : 'missing',
    contextAvailable,
    initiatorAndSpecifierCandidateCount: candidates.length,
  });
}

function settleImportAttempt(importAttemptId, outcome, error) {
  const attempt = traceState.attempts.get(importAttemptId);
  if (!attempt) return;

  attempt.outcome = outcome;
  attempt.phase = `settled-${outcome}`;
  writeEvent(`pdfjs.import.${outcome}`, {
    environmentId: attempt.environmentId,
    importAttemptId,
    processingIds: [...attempt.processingIds],
    errorName: typeof error?.name === 'string' ? error.name : null,
    errorClassification:
      error?.message === 'Test environment has been torn down'
        ? 'jest_environment_torn_down'
        : error
          ? 'other'
          : null,
  });
}

function recordProcessingEvent(event, metadata = {}) {
  writeEvent(event, metadata);
}

module.exports = {
  createProcessingId,
  observeDynamicImportCallback,
  markNativeImportExpressionInvoked,
  nativeImportCallbackEntered,
  recordEnvironmentTeardownCompleted,
  recordEnvironmentTeardownStarted,
  recordProcessingEvent,
  recordRuntimeTeardown,
  registerEnvironment,
  registerImportAttempt,
  registerSourceTextModule,
  registerVmScript,
  settleImportAttempt,
};
