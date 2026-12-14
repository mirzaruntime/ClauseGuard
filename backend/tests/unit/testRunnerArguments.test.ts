import path from 'node:path';
import { createSafeJestEnvironment, parseRunnerArguments } from '../runSafeJest';

const backendRoot = path.resolve(__dirname, '../..');
const unitPath = 'tests/unit/user.service.test.ts';
const secondUnitPath = 'tests/unit/reminder.service.test.ts';
const integrationPath = 'tests/integration/contract.flow.test.ts';
const secondIntegrationPath = 'tests/integration/auth.flow.test.ts';

describe('safe test runner argument validation', () => {
  it('allows one unit test path in unit mode', () => {
    const result = parseRunnerArguments('unit', ['--runTestsByPath', unitPath], backendRoot);

    expect(result.testPaths).toEqual([path.resolve(backendRoot, unitPath)]);
  });

  it('allows multiple unit test paths in unit mode', () => {
    const result = parseRunnerArguments(
      'unit',
      ['--runTestsByPath', unitPath, secondUnitPath],
      backendRoot,
    );

    expect(result.testPaths).toEqual([
      path.resolve(backendRoot, unitPath),
      path.resolve(backendRoot, secondUnitPath),
    ]);
  });

  it('allows one integration test path in integration mode', () => {
    const result = parseRunnerArguments(
      'integration',
      ['--runTestsByPath', integrationPath],
      backendRoot,
    );

    expect(result.testPaths).toEqual([path.resolve(backendRoot, integrationPath)]);
  });

  it('allows multiple integration test paths in integration mode', () => {
    const result = parseRunnerArguments(
      'integration',
      ['--runTestsByPath', integrationPath, secondIntegrationPath],
      backendRoot,
    );

    expect(result.testPaths).toEqual([
      path.resolve(backendRoot, integrationPath),
      path.resolve(backendRoot, secondIntegrationPath),
    ]);
  });

  it('normalizes Windows-style separators', () => {
    const windowsStylePath = 'tests\\integration\\contract.flow.test.ts';
    const result = parseRunnerArguments(
      'integration',
      ['--runTestsByPath', windowsStylePath],
      backendRoot,
    );

    expect(result.testPaths).toEqual([path.resolve(backendRoot, integrationPath)]);
  });

  it('rejects a unit invocation selecting integration tests', () => {
    expect(() =>
      parseRunnerArguments('unit', ['--runTestsByPath', integrationPath], backendRoot),
    ).toThrow(/inside tests\/unit/);
  });

  it('rejects an integration invocation selecting unit tests', () => {
    expect(() =>
      parseRunnerArguments('integration', ['--runTestsByPath', unitPath], backendRoot),
    ).toThrow(/inside tests\/integration/);
  });

  it('rejects absolute paths', () => {
    expect(() =>
      parseRunnerArguments(
        'unit',
        ['--runTestsByPath', path.resolve(backendRoot, unitPath)],
        backendRoot,
      ),
    ).toThrow(/inside tests\/unit/);
  });

  it('rejects parent-directory traversal', () => {
    expect(() =>
      parseRunnerArguments(
        'integration',
        ['--runTestsByPath', 'tests/integration/../unit/user.service.test.ts'],
        backendRoot,
      ),
    ).toThrow(/inside tests\/integration/);
  });

  it('rejects paths outside the selected test directory', () => {
    expect(() =>
      parseRunnerArguments('unit', ['--runTestsByPath', 'tests/helpers/setupEnv.ts'], backendRoot),
    ).toThrow(/inside tests\/unit/);
  });

  it('rejects paths that escape after normalization', () => {
    expect(() =>
      parseRunnerArguments(
        'unit',
        ['--runTestsByPath', 'tests/unit/subdir/../../integration/auth.flow.test.ts'],
        backendRoot,
      ),
    ).toThrow(/inside tests\/unit/);
  });

  it('rejects non-test files', () => {
    expect(() =>
      parseRunnerArguments('unit', ['--runTestsByPath', 'tests/unit/testDatabaseSafety.ts'], backendRoot),
    ).toThrow(/\.test\.ts/);
  });

  it('rejects a missing path after --runTestsByPath', () => {
    expect(() => parseRunnerArguments('integration', ['--runTestsByPath'], backendRoot)).toThrow(
      /one or more explicit test paths/,
    );
  });

  it('rejects malformed selector arguments', () => {
    expect(() =>
      parseRunnerArguments('integration', ['--testPathPattern', integrationPath], backendRoot),
    ).toThrow(/--runTestsByPath/);
  });

  it('keeps watch mode limited to unfiltered unit runs', () => {
    expect(parseRunnerArguments('unit', ['--watch'], backendRoot)).toEqual({
      watch: true,
      testPaths: [],
    });
    expect(() => parseRunnerArguments('integration', ['--watch'], backendRoot)).toThrow(
      /Only the unit test runner/,
    );
    expect(() =>
      parseRunnerArguments('unit', ['--watch', '--runTestsByPath', unitPath], backendRoot),
    ).toThrow(/cannot be combined/);
  });
});

describe('safe Jest child environment', () => {
  const uploadDirectory = {
    path: 'C:\\temp\\clauseguard-test-uploads',
    marker: 'owned-marker',
  };
  const approvedUri =
    'mongodb://127.0.0.1:27018/clauseguard_test_phase1_11917dae-114a-432b-8140-aec62de5e8c5?directConnection=true';
  const approvedTarget =
    '127.0.0.1:27018/clauseguard_test_phase1_11917dae-114a-432b-8140-aec62de5e8c5';

  it('keeps only safe runtime variables for unit tests and drops inherited secrets', () => {
    const childEnvironment = createSafeJestEnvironment({
      Path: 'C:\\node',
      SystemRoot: 'C:\\Windows',
      TEMP: 'C:\\temp',
      NODE_OPTIONS: '--require C:\\secret-loader.js',
      NODE_PATH: 'C:\\private-modules',
      MONGODB_URI: 'mongodb://production.example.com/customer',
      TEST_MONGODB_URI: approvedUri,
      TEST_MONGODB_APPROVED_TARGET: approvedTarget,
      JWT_SECRET: 'parent-jwt-secret',
      RESEND_API_KEY: 'parent-email-key',
      GEMINI_API_KEY: 'parent-ai-key',
      GROQ_API_KEY: 'parent-provider-key',
      AWS_ACCESS_KEY_ID: 'parent-cloud-key',
      UPLOAD_DIR: 'C:\\parent-uploads',
    }, 'unit', uploadDirectory);

    expect(childEnvironment).toEqual({
      Path: 'C:\\node',
      SystemRoot: 'C:\\Windows',
      TEMP: 'C:\\temp',
      NODE_ENV: 'test',
      NODE_OPTIONS: '--experimental-vm-modules',
      UPLOAD_DIR: uploadDirectory.path,
      CLAUDEGUARD_TEST_UPLOAD_MARKER: uploadDirectory.marker,
    });
  });

  it('passes only the explicitly approved database settings to integration tests', () => {
    const childEnvironment = createSafeJestEnvironment({
      PATH: 'C:\\node',
      TEST_MONGODB_URI: approvedUri,
      TEST_MONGODB_APPROVED_TARGET: approvedTarget,
      MONGODB_URI: 'mongodb://production.example.com/customer',
      JWT_SECRET: 'parent-jwt-secret',
      RESEND_API_KEY: 'parent-email-key',
    }, 'integration', uploadDirectory);

    expect(childEnvironment.TEST_MONGODB_URI).toBe(approvedUri);
    expect(childEnvironment.TEST_MONGODB_APPROVED_TARGET).toBe(approvedTarget);
    expect(childEnvironment.MONGODB_URI).toBeUndefined();
    expect(childEnvironment.JWT_SECRET).toBeUndefined();
    expect(childEnvironment.RESEND_API_KEY).toBeUndefined();
  });

  it('requires explicit approved database settings for integration child environments', () => {
    expect(() => createSafeJestEnvironment({}, 'integration', uploadDirectory)).toThrow(
      /explicitly approved test MongoDB target/,
    );
  });

  it.each([
    [
      'mismatched URI identity',
      approvedUri,
      `${approvedTarget}-other`,
    ],
    [
      'unapproved port',
      approvedUri.replace(':27018', ':27017'),
      approvedTarget,
    ],
    [
      'unapproved database name',
      approvedUri.replace('clauseguard_test_phase1_11917dae-114a-432b-8140-aec62de5e8c5', 'clauseguard_test_phase1_01917dae-114a-432b-8140-aec62de5e8c5'),
      '127.0.0.1:27018/clauseguard_test_phase1_01917dae-114a-432b-8140-aec62de5e8c5',
    ],
    [
      'malformed URI',
      'not-a-mongodb-uri',
      approvedTarget,
    ],
  ])('rejects integration targets with %s', (_description, uri, identity) => {
    expect(() => createSafeJestEnvironment({
      TEST_MONGODB_URI: uri,
      TEST_MONGODB_APPROVED_TARGET: identity,
    }, 'integration', uploadDirectory)).toThrow();
  });
});
