import { connectDatabase, disconnectDatabase } from '../config/database';
import { Contract } from '../models/Contract';
import { Obligation } from '../models/Obligation';
import { Reminder } from '../models/Reminder';
import { User } from '../models/User';
import { ContractProcessingJob } from '../models/ContractProcessingJob';
import { logger } from '../utils/logger';

/** Adds indexes declared by the models without dropping unrelated indexes. */
async function createIndexes(): Promise<void> {
  try {
    await connectDatabase();
    await Promise.all([
      User.createIndexes(),
      ContractProcessingJob.createIndexes(),
      Contract.createIndexes(),
      Obligation.createIndexes(),
      Reminder.createIndexes(),
    ]);
    logger.info('database.indexes_created', { modelCount: 5 });
  } finally {
    await disconnectDatabase();
  }
}

void createIndexes().catch((error: unknown) => {
  logger.error('database.index_creation_failed', {
    error: error instanceof Error ? error : new Error(String(error)),
  });
  process.exitCode = 1;
});
