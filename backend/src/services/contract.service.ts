import mongoose, { Types, type FilterQuery } from 'mongoose';
import { Contract, type ContractDocument, type IContract } from '../models/Contract';
import { Obligation } from '../models/Obligation';
import { Reminder } from '../models/Reminder';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';
import { buildPagination } from '../utils/apiResponse';
import { toObjectId } from '../utils/objectId';
import type { PaginatedResult } from '../types';
import type { ListContractsQuery } from '../validators/contract.validator';
import { removeDocument, sanitizeFileName, storeDocument } from './document.service';
import * as processingService from './processing.service';

export interface UploadContractInput {
  ownerId: string;
  title?: string;
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}

/** Derives a human title from the filename when the client did not supply one. */
function deriveTitle(providedTitle: string | undefined, fileName: string): string {
  if (providedTitle?.trim()) return providedTitle.trim().slice(0, 200);
  return fileName.replace(/\.pdf$/i, '').trim().slice(0, 200) || 'Untitled contract';
}

export async function uploadContract(input: UploadContractInput): Promise<ContractDocument> {
  const originalFileName = sanitizeFileName(input.originalName);
  const stored = await storeDocument(input.ownerId, input.buffer);

  let contract: ContractDocument;
  try {
    contract = await Contract.create({
      ownerId: toObjectId(input.ownerId, 'user'),
      title: deriveTitle(input.title, originalFileName),
      originalFileName,
      fileReference: stored.fileReference,
      mimeType: input.mimeType,
      fileSize: stored.size,
      checksum: stored.checksum,
      status: 'uploaded',
    });
  } catch (error) {
    // Never leave an orphaned file behind if the database write fails.
    await removeDocument(stored.fileReference, input.ownerId);
    throw error;
  }

  logger.info('contract.uploaded', {
    contractId: contract.id,
    ownerId: input.ownerId,
    fileSize: stored.size,
  });

  void processingService.enqueueContractProcessing(contract.id).catch(() => {
    // Processing errors are recorded on the contract and do not affect upload success.
  });

  return contract;
}

/** Re-queues a failed contract once, scoped to its owner. */
export async function retryContractProcessing(
  ownerId: string,
  contractId: string,
): Promise<ContractDocument> {
  const ownerObjectId = toObjectId(ownerId, 'user');
  const contractObjectId = toObjectId(contractId, 'contract');
  const contract = await Contract.findOneAndUpdate(
    { _id: contractObjectId, ownerId: ownerObjectId, status: 'failed' },
    {
      $set: { status: 'uploaded', processingError: null },
      $unset: {
        pageCount: 1,
        extractedTextLength: 1,
        textTruncated: 1,
        contractSummary: 1,
        analyzedAt: 1,
      },
    },
    { new: true, runValidators: true },
  );

  if (!contract) {
    const ownedContract = await Contract.findOne({ _id: contractObjectId, ownerId: ownerObjectId })
      .select('_id status')
      .lean();
    if (!ownedContract) throw ApiError.notFound('Contract not found', 'CONTRACT_NOT_FOUND');
    throw ApiError.conflict(
      'Only a failed contract can be retried',
      'CONTRACT_NOT_FAILED',
    );
  }

  // A failed insertMany may have persisted only some AI candidates. They have
  // not completed the review workflow, so replace only these unconfirmed rows.
  try {
    await Obligation.deleteMany({
      contractId: contractObjectId,
      ownerId: ownerObjectId,
      aiGenerated: true,
      status: 'potential',
    });
  } catch (error) {
    await Contract.updateOne(
      { _id: contractObjectId, ownerId: ownerObjectId, status: 'uploaded' },
      {
        $set: {
          status: 'failed',
          processingError: {
            stage: 'persistence',
            code: 'RETRY_PREPARATION_FAILED',
            message: 'Could not prepare contract for retry',
            occurredAt: new Date(),
          },
        },
      },
    );
    throw error;
  }

  logger.info('contract.processing_retried', { contractId, ownerId });
  void import('../jobs/contract-processing.worker').then(({ retryQueuedContractProcessing }) =>
    retryQueuedContractProcessing(contract.id),
  ).catch(() => {
    // Processing errors are recorded on the contract and do not affect this response.
  });

  return contract;
}

export async function listContracts(
  ownerId: string,
  query: ListContractsQuery,
): Promise<PaginatedResult<ContractDocument>> {
  const filter: FilterQuery<IContract> = { ownerId: toObjectId(ownerId, 'user') };
  if (query.status) filter.status = query.status;
  if (query.search) {
    // Escaped so user input cannot be used as a regular expression.
    const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.title = mongoose.trusted({ $regex: escaped, $options: 'i' });
  }

  const sort: Record<string, 1 | -1> = { [query.sortBy]: query.sortOrder === 'asc' ? 1 : -1 };
  const skip = (query.page - 1) * query.limit;

  const [items, total] = await Promise.all([
    Contract.find(filter).sort(sort).skip(skip).limit(query.limit),
    Contract.countDocuments(filter),
  ]);

  return { items, pagination: buildPagination(query.page, query.limit, total) };
}

/** Every read is scoped by ownerId; a non-owner gets a 404, not a 403. */
export async function getContractForOwner(
  ownerId: string,
  contractId: string,
): Promise<ContractDocument> {
  const contract = await Contract.findOne({
    _id: toObjectId(contractId, 'contract'),
    ownerId: toObjectId(ownerId, 'user'),
  });

  if (!contract) throw ApiError.notFound('Contract not found', 'CONTRACT_NOT_FOUND');
  return contract;
}

export async function getContractDetails(ownerId: string, contractId: string) {
  const contract = await getContractForOwner(ownerId, contractId);

  const obligationCounts = await Obligation.aggregate<{ _id: string; count: number }>([
    { $match: { contractId: new Types.ObjectId(contract.id as string) } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);

  return {
    contract,
    obligationSummary: obligationCounts.reduce<Record<string, number>>((acc, entry) => {
      acc[entry._id] = entry.count;
      return acc;
    }, {}),
  };
}

/** Deletes the contract, its obligations, their reminders and the stored file. */
export async function deleteContract(ownerId: string, contractId: string): Promise<void> {
  const contract = await getContractForOwner(ownerId, contractId);
  const contractObjectId = new Types.ObjectId(contract.id as string);

  await Reminder.deleteMany({ contractId: contractObjectId, ownerId: contract.ownerId });
  await Obligation.deleteMany({ contractId: contractObjectId, ownerId: contract.ownerId });
  await Contract.deleteOne({ _id: contractObjectId, ownerId: contract.ownerId });
  await removeDocument(contract.fileReference, String(contract.ownerId));

  logger.info('contract.deleted', { contractId: contract.id, ownerId });
}
