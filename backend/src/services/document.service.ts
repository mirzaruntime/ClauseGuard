import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { Readable } from 'node:stream';
import { env } from '../config/env';
import { PDF_MAGIC_BYTES } from '../config/constants';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';

export interface StoredDocument {
  /** Storage key relative to UPLOAD_DIR. Never an absolute path. */
  fileReference: string;
  checksum: string;
  size: number;
}

export interface DocumentStore {
  store(ownerId: string, buffer: Buffer): Promise<StoredDocument>;
  read(fileReference: string, ownerId?: string): Promise<Buffer>;
  remove(fileReference: string, ownerId?: string): Promise<void>;
}

/**
 * Local filesystem document storage.
 *
 * The public surface (store / read / remove) is deliberately narrow so this
 * module can be swapped for S3 or another object store without touching
 * contract business logic.
 */

function assertSafeReference(fileReference: string): void {
  const normalized = path.normalize(fileReference);
  if (path.isAbsolute(normalized) || normalized.startsWith('..')) {
    throw ApiError.badRequest('Invalid file reference', 'INVALID_FILE_REFERENCE');
  }
}

function resolveAbsolutePath(fileReference: string): string {
  assertSafeReference(fileReference);
  const absolute = path.resolve(env.uploadDirAbsolute, fileReference);
  // Defence in depth against path traversal.
  if (!absolute.startsWith(path.resolve(env.uploadDirAbsolute) + path.sep)) {
    throw ApiError.badRequest('Invalid file reference', 'INVALID_FILE_REFERENCE');
  }
  return absolute;
}

export async function ensureUploadDirectory(): Promise<void> {
  if (env.DOCUMENT_STORAGE === 'gridfs') return;
  await fs.mkdir(env.uploadDirAbsolute, { recursive: true });
}

/** Rejects anything that is not a real PDF, regardless of the declared MIME type. */
export function assertPdfBuffer(buffer: Buffer): void {
  if (!buffer || buffer.length === 0) {
    throw ApiError.badRequest('Uploaded file is empty', 'EMPTY_FILE');
  }
  if (!buffer.subarray(0, PDF_MAGIC_BYTES.length).equals(PDF_MAGIC_BYTES)) {
    throw ApiError.unsupportedMediaType(
      'Uploaded file is not a valid PDF document',
      'INVALID_PDF_SIGNATURE',
    );
  }
}

/** Sanitises a client-supplied filename for display purposes only. */
export function sanitizeFileName(originalName: string): string {
  const base = path.basename(originalName || 'contract.pdf');
  const cleaned = base.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, ' ').trim();
  return (cleaned || 'contract.pdf').slice(0, 255);
}

export async function storeDocument(ownerId: string, buffer: Buffer): Promise<StoredDocument> {
  assertPdfBuffer(buffer);

  if (env.DOCUMENT_STORAGE === 'gridfs') {
    return storeInGridFs(ownerId, buffer);
  }

  await ensureUploadDirectory();

  const ownerDirectory = ownerId.replace(/[^a-f0-9]/gi, '');
  if (!ownerDirectory) {
    throw ApiError.badRequest('Invalid owner identifier', 'INVALID_ID');
  }

  const fileReference = path.posix.join(ownerDirectory, `${randomUUID()}.pdf`);
  const absolutePath = resolveAbsolutePath(fileReference);

  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, buffer, { mode: 0o600 });

  return {
    fileReference,
    checksum: createHash('sha256').update(buffer).digest('hex'),
    size: buffer.length,
  };
}

export async function readDocument(
  fileReference: string,
  onReadError?: (error: unknown) => void,
  ownerId?: string,
): Promise<Buffer> {
  if (fileReference.startsWith('gridfs:')) {
    try {
      return await readFromGridFs(fileReference, ownerId);
    } catch (error) {
      try { onReadError?.(error); } catch { /* diagnostics are best-effort */ }
      if (error instanceof ApiError) throw error;
      throw ApiError.notFound('Stored contract file could not be read', 'FILE_NOT_FOUND');
    }
  }

  const absolutePath = resolveAbsolutePath(fileReference);
  try {
    return await fs.readFile(absolutePath);
  } catch (error) {
    try {
      onReadError?.(error);
    } catch {
      // A diagnostic callback must not replace the safe application error.
    }
    throw ApiError.notFound('Stored contract file could not be read', 'FILE_NOT_FOUND');
  }
}

/** Best-effort deletion; a missing file is not an error. */
export async function removeDocument(fileReference: string, ownerId?: string): Promise<void> {
  if (fileReference.startsWith('gridfs:')) {
    try {
      await removeFromGridFs(fileReference, ownerId);
    } catch (error) {
      logger.warn('Failed to delete stored document', {
        code: (error as NodeJS.ErrnoException).code ?? 'GRIDFS_DELETE_FAILED',
      });
    }
    return;
  }

  try {
    await fs.unlink(resolveAbsolutePath(fileReference));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      logger.warn('Failed to delete stored document', { code });
    }
  }
}

const GRIDFS_REFERENCE_PATTERN = /^gridfs:([a-f\d]{24}):([\da-f-]{36}\.pdf)$/i;
const GRIDFS_BUCKET_NAME = 'contractFiles';

function getGridFsBucket(): mongoose.mongo.GridFSBucket {
  const db = mongoose.connection.db;
  if (!db) throw ApiError.serviceUnavailable('Document storage is not connected', 'STORAGE_UNAVAILABLE');
  return new mongoose.mongo.GridFSBucket(db, { bucketName: GRIDFS_BUCKET_NAME });
}

function parseGridFsReference(fileReference: string, expectedOwnerId?: string) {
  const match = GRIDFS_REFERENCE_PATTERN.exec(fileReference);
  if (!match || (expectedOwnerId && match[1].toLowerCase() !== expectedOwnerId.toLowerCase())) {
    throw ApiError.badRequest('Invalid file reference', 'INVALID_FILE_REFERENCE');
  }
  return { ownerId: match[1], fileName: `${match[1]}/${match[2]}` };
}

async function storeInGridFs(ownerId: string, buffer: Buffer): Promise<StoredDocument> {
  if (!/^[a-f\d]{24}$/i.test(ownerId)) {
    throw ApiError.badRequest('Invalid owner identifier', 'INVALID_ID');
  }
  const id = `${randomUUID()}.pdf`;
  const fileName = `${ownerId}/${id}`;
  const bucket = getGridFsBucket();
  await new Promise<void>((resolve, reject) => {
    const upload = bucket.openUploadStream(fileName, {
      contentType: 'application/pdf',
      metadata: { ownerId },
    });
    upload.once('error', reject);
    upload.once('finish', () => resolve());
    Readable.from(buffer).pipe(upload);
  });
  return {
    fileReference: `gridfs:${ownerId}:${id}`,
    checksum: createHash('sha256').update(buffer).digest('hex'),
    size: buffer.length,
  };
}

async function readFromGridFs(fileReference: string, expectedOwnerId?: string): Promise<Buffer> {
  const { ownerId, fileName } = parseGridFsReference(fileReference, expectedOwnerId);
  const bucket = getGridFsBucket();
  const file = await bucket.find({ filename: fileName, 'metadata.ownerId': ownerId }).next();
  if (!file) throw ApiError.notFound('Stored contract file could not be read', 'FILE_NOT_FOUND');
  const chunks: Buffer[] = [];
  for await (const chunk of bucket.openDownloadStream(file._id)) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function removeFromGridFs(fileReference: string, expectedOwnerId?: string): Promise<void> {
  const { ownerId, fileName } = parseGridFsReference(fileReference, expectedOwnerId);
  const bucket = getGridFsBucket();
  const file = await bucket.find({ filename: fileName, 'metadata.ownerId': ownerId }).next();
  if (file) await bucket.delete(file._id);
}
