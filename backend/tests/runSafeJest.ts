import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { parseApprovedTestDatabaseTarget } from './helpers/testDatabaseSafety';
import { createOwnedUploadDirectory, removeOwnedUploadDirectory } from './helpers/testUploadDirectory';

type TestMode = 'unit' | 'integration';
const mode = process.argv[2] as TestMode | undefined;
const runnerArguments = process.argv.slice(3);
const SAFE_PARENT_ENVIRONMENT_KEYS = [
  'PATH',
  'SYSTEMROOT',
  'WINDIR',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'COMSPEC',
  'PATHEXT',
  'CI',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
  'TERM',
  'NO_COLOR',
  'FORCE_COLOR',
] as const;

export interface RunnerArguments {
  watch: boolean;
  testPaths: string[];
}

export interface OwnedUploadDirectory {
  path: string;
  marker: string;
}

/** Builds the child environment without inheriting application credentials. */
export function createSafeJestEnvironment(
  parentEnvironment: NodeJS.ProcessEnv,
  selectedMode: TestMode,
  uploadDirectory: OwnedUploadDirectory,
): NodeJS.ProcessEnv {
  const childEnvironment: NodeJS.ProcessEnv = {};
  const parentKeys = Object.keys(parentEnvironment);

  for (const allowedKey of SAFE_PARENT_ENVIRONMENT_KEYS) {
    const parentKey = parentKeys.find((key) => key.toUpperCase() === allowedKey);
    if (parentKey) {
      const value = parentEnvironment[parentKey];
      if (value !== undefined) childEnvironment[parentKey] = value;
    }
  }

  childEnvironment.NODE_ENV = 'test';
  childEnvironment.NODE_OPTIONS = '--experimental-vm-modules';
  childEnvironment.UPLOAD_DIR = uploadDirectory.path;
  childEnvironment.CLAUDEGUARD_TEST_UPLOAD_MARKER = uploadDirectory.marker;

  if (selectedMode === 'integration') {
    const testMongoUri = parentEnvironment.TEST_MONGODB_URI;
    const approvedTarget = parentEnvironment.TEST_MONGODB_APPROVED_TARGET;
    if (!testMongoUri || !approvedTarget) {
      throw new Error('Integration tests require an explicitly approved test MongoDB target');
    }
    const validatedTarget = parseApprovedTestDatabaseTarget(testMongoUri, approvedTarget);
    childEnvironment.TEST_MONGODB_URI = validatedTarget.uri;
    childEnvironment.TEST_MONGODB_APPROVED_TARGET = validatedTarget.identity;
  }

  return childEnvironment;
}

function assertMode(value: TestMode | undefined): asserts value is TestMode {
  if (value !== 'unit' && value !== 'integration') {
    throw new Error('Usage: runSafeJest.ts <unit|integration>');
  }
}

/** Parses runner options and restricts selected files to the active test mode. */
export function parseRunnerArguments(
  selectedMode: TestMode,
  args: string[],
  cwd = process.cwd(),
): RunnerArguments {
  const watchArguments = args.filter((argument) => argument === '--watch');
  const watch = watchArguments.length === 1;
  const testPathArguments = args.filter((argument) => argument !== '--watch');

  if (watchArguments.length > 1) {
    throw new Error('The --watch option may only be provided once');
  }
  if (watch && selectedMode !== 'unit') {
    throw new Error('Only the unit test runner supports the --watch option');
  }
  if (watch && testPathArguments.length > 0) {
    throw new Error('The --watch option cannot be combined with explicit test paths');
  }
  if (testPathArguments.length === 0) return { watch, testPaths: [] };
  if (testPathArguments[0] !== '--runTestsByPath' || testPathArguments.length < 2) {
    throw new Error('Use --runTestsByPath followed by one or more explicit test paths');
  }

  const permittedRoot = path.resolve(cwd, 'tests', selectedMode);
  const testPaths = testPathArguments.slice(1).map((testPath) => {
    const portablePath = testPath.replace(/\\/g, '/');
    const pathSegments = portablePath.split('/');

    if (
      path.isAbsolute(testPath) ||
      path.win32.isAbsolute(testPath) ||
      pathSegments.includes('..')
    ) {
      throw new Error(`Selected test paths must stay inside tests/${selectedMode}`);
    }

    // Accept either slash style on Windows while resolving against the runner's cwd.
    const normalizedPath = testPath.replace(/[\\/]+/g, path.sep);
    const resolvedPath = path.resolve(cwd, normalizedPath);
    const relativePath = path.relative(permittedRoot, resolvedPath);
    const escapesRoot =
      relativePath === '..' ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath);

    if (escapesRoot || relativePath === '') {
      throw new Error(`Selected test paths must stay inside tests/${selectedMode}`);
    }
    if (!resolvedPath.endsWith('.test.ts')) {
      throw new Error('Selected test paths must be .test.ts files');
    }

    return resolvedPath;
  });

  return { watch, testPaths };
}

async function main(): Promise<void> {
  assertMode(mode);
  const parsedArguments = parseRunnerArguments(mode, runnerArguments);

  // The separately supplied, non-secret identity must match the URI exactly.
  // Parsing happens before any test process or database connection is started.
  if (mode === 'integration') {
    parseApprovedTestDatabaseTarget(
      process.env.TEST_MONGODB_URI,
      process.env.TEST_MONGODB_APPROVED_TARGET,
    );
  }

  const ownedUploadDirectory = await createOwnedUploadDirectory();
  const childEnvironment = createSafeJestEnvironment(
    process.env,
    mode,
    ownedUploadDirectory,
  );

  const jestConfig = mode === 'unit' ? 'jest.unit.config.js' : 'jest.integration.config.js';
  const jestCli = path.resolve(process.cwd(), 'node_modules', 'jest', 'bin', 'jest.js');
  const jestArguments = ['--config', jestConfig, '--runInBand'];
  if (parsedArguments.watch) jestArguments.push('--watch');
  if (parsedArguments.testPaths.length > 0) {
    jestArguments.push('--runTestsByPath', ...parsedArguments.testPaths);
  }
  let exitCode = 1;
  let spawnFailure: Error | undefined;

  try {
    const result = spawnSync(process.execPath, [jestCli, ...jestArguments], {
      cwd: process.cwd(),
      env: childEnvironment,
      stdio: 'inherit',
    });
    spawnFailure = result.error;
    exitCode = result.status ?? 1;
  } finally {
    await removeOwnedUploadDirectory(ownedUploadDirectory);
  }

  if (spawnFailure) throw new Error(`Could not start the ${mode} Jest process`);
  process.exitCode = exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Test runner failed';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
