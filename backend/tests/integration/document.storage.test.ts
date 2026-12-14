import {
  clearTestDatabase,
  connectTestDatabase,
  describeWithDb,
  disconnectTestDatabase,
} from '../helpers/database';
import { env } from '../../src/config/env';
import { readDocument, removeDocument, storeDocument } from '../../src/services/document.service';
import { buildTestPdf } from '../helpers/pdf';

describeWithDb('persistent GridFS document storage', () => {
  beforeAll(async () => connectTestDatabase());
  afterEach(async () => clearTestDatabase());
  afterAll(async () => disconnectTestDatabase());

  it('stores, reads and deletes an owner-scoped PDF from MongoDB GridFS', async () => {
    const previousStorage = env.DOCUMENT_STORAGE;
    env.DOCUMENT_STORAGE = 'gridfs';
    const ownerId = '507f1f77bcf86cd799439011';
    const otherOwnerId = '507f1f77bcf86cd799439012';
    const original = buildTestPdf();

    try {
      const stored = await storeDocument(ownerId, original);
      expect(stored.fileReference).toMatch(/^gridfs:507f1f77bcf86cd799439011:/);
      expect(stored.size).toBe(original.length);
      expect(await readDocument(stored.fileReference, undefined, ownerId)).toEqual(original);
      await expect(readDocument(stored.fileReference, undefined, otherOwnerId))
        .rejects.toMatchObject({ code: 'INVALID_FILE_REFERENCE' });

      await removeDocument(stored.fileReference, ownerId);
      await expect(readDocument(stored.fileReference, undefined, ownerId))
        .rejects.toMatchObject({ code: 'FILE_NOT_FOUND' });
    } finally {
      env.DOCUMENT_STORAGE = previousStorage;
    }
  });
});
