import mongoose, { type Connection } from 'mongoose';
import {
  assertApprovedTestConnection,
  parseApprovedTestDatabaseTarget,
  type ApprovedTestDatabaseTarget,
} from './testDatabaseSafety';

export const describeWithDb: jest.Describe = describe;

export function getApprovedTestDatabaseTarget(
  uri = process.env.TEST_MONGODB_URI,
  approvedIdentity = process.env.TEST_MONGODB_APPROVED_TARGET,
): ApprovedTestDatabaseTarget {
  return parseApprovedTestDatabaseTarget(uri, approvedIdentity);
}

export async function connectTestDatabase(): Promise<void> {
  const target = getApprovedTestDatabaseTarget();
  try {
    await mongoose.connect(target.uri, { serverSelectionTimeoutMS: 5000 });
    assertApprovedTestConnection(mongoose.connection, target);
  } catch (error) {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    if (error instanceof Error && error.message.startsWith('Unsafe test MongoDB configuration:')) {
      throw error;
    }
    throw new Error('Could not connect to the approved test MongoDB target; connection details withheld');
  }
}

export async function clearTestDatabase(
  connection: Connection = mongoose.connection,
): Promise<void> {
  const target = getApprovedTestDatabaseTarget();
  assertApprovedTestConnection(connection, target);
  if (!connection.db) throw new Error('Approved test database has no active driver connection');

  const collections = await connection.db.collections();
  for (const collection of collections) {
    await collection.deleteMany({});
  }
}

export async function dropApprovedTestDatabase(
  connection: Connection = mongoose.connection,
): Promise<void> {
  const target = getApprovedTestDatabaseTarget();
  assertApprovedTestConnection(connection, target);
  await connection.dropDatabase();
}

export async function disconnectTestDatabase(
  connection: Connection = mongoose.connection,
): Promise<void> {
  if (connection.readyState === 0) return;

  try {
    await dropApprovedTestDatabase(connection);
  } finally {
    if (connection === mongoose.connection) await mongoose.disconnect();
    else await connection.close();
  }
}
