import { lstat, mkdir, mkdtemp, readFile, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createOwnedUploadDirectory,
  assertOwnedMarkerStats,
  removeOwnedUploadDirectory,
} from '../helpers/testUploadDirectory';

describe('owned upload directory cleanup', () => {
  it('rejects a symlinked directory without touching its target', async () => {
    const owned = await createOwnedUploadDirectory();
    const outside = await mkdtemp(path.join(os.tmpdir(), 'clauseguard-outside-'));
    const sentinel = path.join(outside, 'keep.txt');
    await writeFile(sentinel, 'preserve');

    try {
      await rm(owned.path, { recursive: true });
      await symlink(outside, owned.path, 'junction');
      await expect(removeOwnedUploadDirectory(owned)).rejects.toThrow(/replaced|non-directory|outside/);
      await expect(readFile(sentinel, 'utf8')).resolves.toBe('preserve');
    } finally {
      const details = await lstat(owned.path).catch(() => undefined);
      if (details?.isSymbolicLink()) await unlink(owned.path);
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects a symlinked ownership marker without touching its target', async () => {
    const owned = await createOwnedUploadDirectory();
    const outside = await mkdtemp(path.join(os.tmpdir(), 'clauseguard-marker-'));
    const externalMarker = path.join(outside, 'marker.txt');
    const ownedMarker = path.join(owned.path, '.codex-test-run');
    await writeFile(externalMarker, owned.marker);

    try {
      await unlink(ownedMarker);
      try {
        await symlink(externalMarker, ownedMarker, 'file');
      } catch (error) {
        if (['EPERM', 'EACCES', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) {
          // Windows may disable unprivileged file symlink creation. The direct
          // lstat validation case below still exercises the rejection branch.
          const fakeStats = {
            isFile: () => true,
            isSymbolicLink: () => true,
            dev: owned.markerDev,
            ino: owned.markerIno,
          } as Awaited<ReturnType<typeof lstat>>;
          expect(() => assertOwnedMarkerStats(fakeStats, owned.markerDev, owned.markerIno))
            .toThrow(/invalid ownership marker/);
          return;
        }
        throw error;
      }
      await expect(removeOwnedUploadDirectory(owned)).rejects.toThrow(/invalid ownership marker/);
      await expect(readFile(externalMarker, 'utf8')).resolves.toBe(owned.marker);
    } finally {
      await unlink(ownedMarker).catch(() => undefined);
      await rm(owned.path, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects marker metadata reported as a symlink', async () => {
    const owned = await createOwnedUploadDirectory();
    const fakeStats = {
      isFile: () => true,
      isSymbolicLink: () => true,
      dev: owned.markerDev,
      ino: owned.markerIno,
    } as Awaited<ReturnType<typeof lstat>>;
    try {
      expect(() => assertOwnedMarkerStats(fakeStats, owned.markerDev, owned.markerIno))
        .toThrow(/invalid ownership marker/);
    } finally {
      await removeOwnedUploadDirectory(owned);
    }
  });

  it('rejects traversal paths and leaves the owned directory intact', async () => {
    const owned = await createOwnedUploadDirectory();
    const traversal = path.join(owned.path, '..', 'outside');
    try {
      await expect(removeOwnedUploadDirectory({ ...owned, path: traversal })).rejects.toThrow();
      await expect(lstat(owned.path)).resolves.toBeDefined();
    } finally {
      await removeOwnedUploadDirectory(owned);
    }
  });

  it('rejects a mismatched ownership marker and preserves the directory', async () => {
    const owned = await createOwnedUploadDirectory();
    try {
      await expect(removeOwnedUploadDirectory({ ...owned, marker: 'another-run' })).rejects.toThrow(/mismatched ownership/);
      await expect(lstat(owned.path)).resolves.toBeDefined();
    } finally {
      await removeOwnedUploadDirectory(owned);
    }
  });

  it('rejects a replaced directory even when the replacement copies the marker', async () => {
    const owned = await createOwnedUploadDirectory();
    const movedOriginal = `${owned.path}.original`;
    try {
      await rename(owned.path, movedOriginal);
      await mkdir(owned.path);
      await writeFile(path.join(owned.path, '.codex-test-run'), owned.marker, { mode: 0o600 });

      await expect(removeOwnedUploadDirectory(owned)).rejects.toThrow(/replaced|non-directory/);
      await expect(lstat(owned.path)).resolves.toBeDefined();
      await expect(lstat(movedOriginal)).resolves.toBeDefined();
    } finally {
      await rm(owned.path, { recursive: true, force: true });
      await rename(movedOriginal, owned.path).catch(() => undefined);
      await removeOwnedUploadDirectory(owned);
    }
  });
});
