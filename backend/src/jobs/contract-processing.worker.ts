import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { Contract } from '../models/Contract';
import { ContractProcessingJob } from '../models/ContractProcessingJob';
import { Obligation } from '../models/Obligation';
import { logger } from '../utils/logger';
import { processContract } from '../services/processing.service';

const MAX_ATTEMPTS = 3;
const LEASE_MS = 5 * 60_000;
const POLL_MS = 1_000;
let workerTimer: NodeJS.Timeout | undefined;
let activeWork: Promise<void> | undefined;

async function processClaimedJob(
  job: InstanceType<typeof ContractProcessingJob>,
): Promise<void> {
  const contractId = String(job.contractId);
  const lockToken = job.lockToken;
  if (!lockToken) return;

  const heartbeat = setInterval(() => {
    void ContractProcessingJob.updateOne(
      { _id: job._id, state: 'running', lockToken },
      { $set: { lockedUntil: new Date(Date.now() + LEASE_MS) } },
    ).catch((error: unknown) => {
      logger.error('contract.processing_lease_renewal_failed', {
        contractId,
        error: error instanceof Error ? error : new Error(String(error)),
      });
    });
  }, Math.floor(LEASE_MS / 3));
  heartbeat.unref();

  try {
    if (job.attempts > 1) {
      // A worker may have died after partially persisting suggestions. They
      // remain unconfirmed and are replaced before the recovered attempt.
      await Obligation.deleteMany({
        contractId: job.contractId,
        aiGenerated: true,
        status: 'potential',
      });
    }

    await processContract(contractId);
    const contract = await Contract.findById(job.contractId).select('status').lean();
    if (!contract || contract.status === 'review') {
      await ContractProcessingJob.updateOne(
        { _id: job._id, state: 'running', lockToken },
        { $set: { state: 'completed', completedAt: new Date() }, $unset: { lockToken: 1, lockedUntil: 1 } },
      );
      return;
    }

    // Expected PDF/AI/data failures are terminal for this run and use the
    // existing owner-authorized retry endpoint for recovery.
    await ContractProcessingJob.updateOne(
      { _id: job._id, state: 'running', lockToken },
      { $set: { state: 'failed', completedAt: new Date() }, $unset: { lockToken: 1, lockedUntil: 1 } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 200) : 'Processing worker failed';
    const exhausted = job.attempts >= job.maxAttempts;
    await ContractProcessingJob.updateOne(
      { _id: job._id, state: 'running', lockToken },
      exhausted
        ? {
            $set: { state: 'failed', lastError: message, completedAt: new Date() },
            $unset: { lockToken: 1, lockedUntil: 1 },
          }
        : {
            $set: {
              state: 'queued',
              lastError: message,
              availableAt: new Date(Date.now() + Math.min(60_000, 1_000 * 2 ** job.attempts)),
            },
            $unset: { lockToken: 1, lockedUntil: 1 },
          },
    );

    if (exhausted) {
      await Contract.updateOne(
        { _id: job.contractId, status: { $in: ['uploaded', 'processing', 'analyzing'] } },
        {
          $set: {
            status: 'failed',
            processingError: {
              stage: 'persistence',
              code: 'PROCESSING_RETRIES_EXHAUSTED',
              message: 'Contract processing could not be completed after repeated attempts',
              occurredAt: new Date(),
            },
          },
        },
      );
    }
    logger.error('contract.processing_worker_error', {
      contractId,
      attempt: job.attempts,
      exhausted,
      error: error instanceof Error ? error : new Error(String(error)),
    });
    throw error;
  } finally {
    clearInterval(heartbeat);
  }
}

export async function processAvailableContractJobs(): Promise<void> {
  if (activeWork) return activeWork;
  activeWork = (async () => {
    const expiredFinalAttempts = await ContractProcessingJob.find({
      state: 'running',
      attempts: mongoose.trusted({ $gte: MAX_ATTEMPTS }),
      lockedUntil: mongoose.trusted({ $lte: new Date() }),
    }).select('_id contractId').limit(100).lean();
    for (const stale of expiredFinalAttempts) {
      const finalized = await ContractProcessingJob.updateOne(
        {
          _id: stale._id,
          state: 'running',
          lockedUntil: mongoose.trusted({ $lte: new Date() }),
        },
        {
          $set: {
            state: 'failed',
            lastError: 'Processing worker lease expired after the final attempt',
            completedAt: new Date(),
          },
          $unset: { lockToken: 1, lockedUntil: 1 },
        },
      );
      if (finalized.modifiedCount > 0) {
        await Contract.updateOne(
          { _id: stale.contractId, status: { $in: ['uploaded', 'processing', 'analyzing'] } },
          {
            $set: {
              status: 'failed',
              processingError: {
                stage: 'persistence',
                code: 'PROCESSING_RETRIES_EXHAUSTED',
                message: 'Contract processing could not be recovered after repeated worker failures',
                occurredAt: new Date(),
              },
            },
          },
        );
      }
    }

    while (true) {
      const now = new Date();
      const job = await ContractProcessingJob.findOneAndUpdate(
        {
          attempts: mongoose.trusted({ $lt: MAX_ATTEMPTS }),
          $or: mongoose.trusted([
            { state: 'queued', availableAt: mongoose.trusted({ $lte: now }) },
            { state: 'running', lockedUntil: mongoose.trusted({ $lte: now }) },
          ]),
        },
        {
          $set: {
            state: 'running',
            lockToken: randomUUID(),
            lockedUntil: new Date(Date.now() + LEASE_MS),
          },
          $inc: { attempts: 1 },
        },
        { new: true, sort: { availableAt: 1, createdAt: 1 } },
      );
      if (!job) return;
      await processClaimedJob(job);
    }
  })().finally(() => {
    activeWork = undefined;
  });
  return activeWork;
}

export async function queueContractProcessing(contractId: string): Promise<void> {
  await ContractProcessingJob.updateOne(
    { contractId },
    {
      $setOnInsert: {
        contractId,
        state: 'queued',
        attempts: 0,
        maxAttempts: MAX_ATTEMPTS,
        availableAt: new Date(),
      },
    },
    { upsert: true },
  );
  await processAvailableContractJobs();
}

export async function retryQueuedContractProcessing(contractId: string): Promise<void> {
  await ContractProcessingJob.updateOne(
    { contractId },
    {
      $set: {
        state: 'queued',
        attempts: 0,
        maxAttempts: MAX_ATTEMPTS,
        availableAt: new Date(),
        lastError: null,
      },
      $unset: { lockedUntil: 1, lockToken: 1, completedAt: 1 },
      $setOnInsert: { contractId },
    },
    { upsert: true },
  );
  await processAvailableContractJobs();
}

export function startContractProcessingWorker(): void {
  if (workerTimer) return;
  workerTimer = setInterval(() => {
    void processAvailableContractJobs().catch((error: unknown) => {
      logger.error('contract.processing_worker_poll_failed', {
        error: error instanceof Error ? error : new Error(String(error)),
      });
    });
  }, POLL_MS);
  workerTimer.unref();
  void processAvailableContractJobs().catch((error: unknown) => {
    logger.error('contract.processing_worker_start_failed', {
      error: error instanceof Error ? error : new Error(String(error)),
    });
  });
}

export async function stopContractProcessingWorker(): Promise<void> {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = undefined;
  if (activeWork) await activeWork;
}
