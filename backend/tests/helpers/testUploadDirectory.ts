import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DIRECTORY_PREFIX = 'clauseguard-phase1-uploads-';
const MARKER_NAME = '.codex-test-run';

export interface OwnedUploadDirectory {
  readonly path: string;
  readonly marker: string;
  readonly directoryDev: number;
  readonly directoryIno: number;
  readonly markerDev: number;
  readonly markerIno: number;
}

function assertOwnedDirectoryStats(
  stats: Awaited<ReturnType<typeof lstat>>,
  expectedDev: number,
  expectedIno: number,
): void {
  if (!stats.isDirectory() || stats.isSymbolicLink() || stats.dev !== expectedDev || stats.ino !== expectedIno) {
    throw new Error('Refusing to remove a replaced or non-directory test upload path');
  }
}

export function assertOwnedMarkerStats(
  stats: Awaited<ReturnType<typeof lstat>>,
  expectedDev: number,
  expectedIno: number,
): void {
  if (!stats.isFile() || stats.isSymbolicLink() || stats.dev !== expectedDev || stats.ino !== expectedIno) {
    throw new Error('Refusing to remove a test upload path with an invalid ownership marker');
  }
}

export async function createOwnedUploadDirectory(): Promise<OwnedUploadDirectory> {
  const directory = await mkdtemp(path.join(os.tmpdir(), DIRECTORY_PREFIX));
  const marker = randomUUID();
  const markerPath = path.join(directory, MARKER_NAME);

  await writeFile(markerPath, marker, { flag: 'wx', mode: 0o600 });
  const [directoryStats, markerStats] = await Promise.all([lstat(directory), lstat(markerPath)]);
  return {
    path: directory,
    marker,
    directoryDev: directoryStats.dev,
    directoryIno: directoryStats.ino,
    markerDev: markerStats.dev,
    markerIno: markerStats.ino,
  };
}

export async function removeOwnedUploadDirectory(owned: OwnedUploadDirectory): Promise<void> {
  const expectedParent = await realpath(os.tmpdir());
  const expectedInputParent = path.resolve(os.tmpdir());
  const requestedPath = path.resolve(owned.path);
  if (
    !path.isAbsolute(owned.path) ||
    path.dirname(requestedPath) !== expectedInputParent ||
    !path.basename(requestedPath).startsWith(DIRECTORY_PREFIX)
  ) {
    throw new Error('Refusing to remove a test upload path outside this run temporary root');
  }

  let initialStats;
  try {
    initialStats = await lstat(owned.path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }

  const initialRealPath = await realpath(owned.path);
  assertOwnedDirectoryStats(initialStats, owned.directoryDev, owned.directoryIno);
  if (
    path.dirname(initialRealPath) !== expectedParent ||
    path.basename(initialRealPath) !== path.basename(owned.path) ||
    !path.basename(initialRealPath).startsWith(DIRECTORY_PREFIX)
  ) {
    throw new Error('Refusing to remove a test upload path outside this run temporary root');
  }

  const markerPath = path.join(initialRealPath, MARKER_NAME);
  const markerStats = await lstat(markerPath);
  assertOwnedMarkerStats(markerStats, owned.markerDev, owned.markerIno);
  if (await readFile(markerPath, 'utf8') !== owned.marker) {
    throw new Error('Refusing to remove a test upload path with mismatched ownership');
  }

  // Recheck both identities and the resolved parent immediately before removal.
  const [finalDirectoryStats, finalMarkerStats, finalRealPath] = await Promise.all([
    lstat(owned.path),
    lstat(markerPath),
    realpath(owned.path),
  ]);
  assertOwnedDirectoryStats(finalDirectoryStats, owned.directoryDev, owned.directoryIno);
  assertOwnedMarkerStats(finalMarkerStats, owned.markerDev, owned.markerIno);
  if (finalRealPath !== initialRealPath || path.dirname(finalRealPath) !== expectedParent) {
    throw new Error('Refusing to remove a replaced test upload path');
  }

  // Remove the validated resolved path. If the input path is swapped for a symlink
  // afterward, this still names the original in-root directory.
  await rm(initialRealPath, { recursive: true, force: false });
}
