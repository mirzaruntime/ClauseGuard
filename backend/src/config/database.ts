import mongoose from 'mongoose';
import { env } from './env';
import { logger } from '../utils/logger';

mongoose.set('strictQuery', true);
// Strips query-operator injection ($gt, $ne, ...) coming from request payloads.
mongoose.set('sanitizeFilter', true);

let connectionPromise: Promise<typeof mongoose> | null = null;

/** Connects to MongoDB once; repeated calls reuse the same connection promise. */
export async function connectDatabase(uri?: string): Promise<typeof mongoose> {
  const connectionUri = uri ?? env.MONGODB_URI;
  if (!connectionUri) {
    throw new Error('MONGODB_URI is required to connect to MongoDB');
  }
  if (mongoose.connection.readyState === 1) return mongoose;
  if (connectionPromise) return connectionPromise;

  mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('error', (error: Error) =>
    logger.error('MongoDB connection error', { error }),
  );

  connectionPromise = mongoose.connect(connectionUri, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 10,
    autoIndex: !env.isProduction,
  });

  try {
    return await connectionPromise;
  } catch (error) {
    connectionPromise = null;
    throw error;
  }
}

export async function disconnectDatabase(): Promise<void> {
  connectionPromise = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

export function databaseStatus(): string {
  const states: Record<number, string> = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] ?? 'unknown';
}
