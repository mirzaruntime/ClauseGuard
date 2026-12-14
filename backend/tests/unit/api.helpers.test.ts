import express from 'express';
import mongoose from 'mongoose';
import {
  createContractProcessingTracker,
  requireCreatedReminder,
  waitForExpectedContractStatus,
  type TestActor,
} from '../helpers/api';
import { Contract } from '../../src/models/Contract';
import { ContractProcessingJob } from '../../src/models/ContractProcessingJob';
import * as documentService from '../../src/services/document.service';
import { uploadContract } from '../../src/services/contract.service';

const actor: TestActor = {
  id: '507f1f77bcf86cd799439011',
  email: 'helper-test@example.com',
  token: 'helper-test-token',
  auth: () => 'Bearer helper-test-token',
};

function contractApp(contract: Record<string, unknown>) {
  const app = express();
  app.get('/api/contracts/:contractId', (_request, response) => {
    response.json({ success: true, data: { contract } });
  });
  return app;
}

describe('integration API helpers', () => {
  it('automatically tracks the real processing promise started by uploadContract', async () => {
    const contractId = '507f1f77bcf86cd799439012';
    let startProcessing!: () => void;
    let failProcessing!: (error: Error) => void;
    const processingStarted = new Promise<void>((resolve) => {
      startProcessing = resolve;
    });
    const processingLookup = new Promise<null>((_resolve, reject) => {
      failProcessing = reject;
    });
    const storedContract = { id: contractId };

    jest.spyOn(documentService, 'storeDocument').mockResolvedValue({
      fileReference: 'test/contract.pdf',
      checksum: 'test-checksum',
      size: 4,
    });
    jest.spyOn(Contract, 'create').mockResolvedValue(storedContract as never);
    jest.spyOn(ContractProcessingJob, 'updateOne').mockResolvedValue({ acknowledged: true } as never);
    jest.spyOn(ContractProcessingJob, 'find').mockReturnValue({
      select: () => ({ limit: () => ({ lean: async () => [] }) }),
    } as never);
    jest.spyOn(ContractProcessingJob, 'findOneAndUpdate')
      .mockResolvedValueOnce({
        _id: new ContractProcessingJob()._id,
        contractId: new mongoose.Types.ObjectId(contractId),
        attempts: 1,
        maxAttempts: 3,
        lockToken: 'unit-test-lock',
      } as never)
      .mockResolvedValue(null as never);
    const findByIdSpy = jest.spyOn(Contract, 'findById').mockImplementation(() => {
      startProcessing();
      return processingLookup as never;
    });
    const tracker = createContractProcessingTracker();

    try {
      const contract = await uploadContract({
        ownerId: '507f1f77bcf86cd799439011',
        originalName: 'agreement.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF'),
      });

      const waiting = tracker.waitForCompletion(contract.id);
      let settled = false;
      void waiting.then(
        () => {
          settled = true;
        },
        () => {
          settled = true;
        },
      );

      await processingStarted;
      expect(findByIdSpy).toHaveBeenCalledWith(contractId);
      expect(settled).toBe(false);

      const processingFailure = new Error('processing lookup failed');
      failProcessing(processingFailure);
      await expect(waiting).rejects.toBe(processingFailure);
      await expect(tracker.waitForCompletion(contract.id)).rejects.toBe(processingFailure);
    } finally {
      try {
        tracker.restore();
      } finally {
        jest.restoreAllMocks();
      }
    }
  });

  it('tracks registered processing promises and waits for them', async () => {
    let finishProcessing!: () => void;
    const completion = new Promise<void>((resolve) => {
      finishProcessing = resolve;
    });
    const tracker = createContractProcessingTracker();

    try {
      tracker.registerCompletion('tracked-contract', completion);
      const waiting = tracker.waitForCompletion('tracked-contract');

      let settled = false;
      void waiting.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      finishProcessing();
      await waiting;
      expect(settled).toBe(true);
    } finally {
      tracker.restore();
    }
  });

  it('preserves a rejection across repeated waits and waitForAll', async () => {
    const tracker = createContractProcessingTracker();
    const processingFailure = new Error('processing failed');
    tracker.registerCompletion('failed-contract', Promise.reject(processingFailure));

    try {
      await expect(tracker.waitForCompletion('failed-contract')).rejects.toBe(processingFailure);
      await expect(tracker.waitForCompletion('failed-contract')).rejects.toBe(processingFailure);
      await expect(tracker.waitForAll()).rejects.toBe(processingFailure);
    } finally {
      tracker.restore();
    }
  });

  it('tracks concurrent operations independently for one contract', async () => {
    let finishFirst!: () => void;
    let failSecond!: (error: Error) => void;
    const first = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    const second = new Promise<void>((_resolve, reject) => {
      failSecond = reject;
    });
    const tracker = createContractProcessingTracker();

    try {
      tracker.registerCompletion('same-contract', first);
      tracker.registerCompletion('same-contract', second);

      const waiting = tracker.waitForCompletion('same-contract');
      let settled = false;
      void waiting.then(
        () => {
          settled = true;
        },
        () => {
          settled = true;
        },
      );

      finishFirst();
      await Promise.resolve();
      expect(settled).toBe(false);

      const processingFailure = new Error('second processing failed');
      failSecond(processingFailure);
      await expect(waiting).rejects.toBe(processingFailure);
      await expect(tracker.waitForCompletion('same-contract')).rejects.toBe(processingFailure);
      await expect(tracker.waitForAll()).rejects.toBe(processingFailure);
    } finally {
      tracker.restore();
    }
  });

  it('rejects waiting when no processing promise was registered', async () => {
    const tracker = createContractProcessingTracker();
    try {
      await expect(tracker.waitForCompletion('unregistered-contract')).rejects.toThrow(
        'No processing completion promise was registered',
      );
      await expect(tracker.waitForAll()).rejects.toThrow(
        'No processing completion promise was registered',
      );
    } finally {
      tracker.restore();
    }
  });

  it('accepts the expected contract status without a database', async () => {
    await expect(
      waitForExpectedContractStatus(
        contractApp({ id: 'contract-1', status: 'review' }),
        actor,
        'contract-1',
        'review',
      ),
    ).resolves.toBeUndefined();
  });

  it('includes contract processing failure details when review was expected', async () => {
    await expect(
      waitForExpectedContractStatus(
        contractApp({
          id: 'contract-2',
          status: 'failed',
          processingError: {
            stage: 'extraction',
            code: 'PDF_EXTRACTION_FAILED',
            message: 'The PDF could not be read.',
          },
        }),
        actor,
        'contract-2',
        'review',
      ),
    ).rejects.toThrow(
      'Contract contract-2 processing failed (stage: extraction, code: PDF_EXTRACTION_FAILED): The PDF could not be read.',
    );
  });

  it('reports reminder HTTP status and sanitized response body on setup failure', () => {
    let failure: unknown;
    try {
      requireCreatedReminder(
        {
          status: 422,
          body: {
            success: false,
            code: 'VALIDATION_ERROR',
            details: { field: 'body.obligationId' },
            accessToken: 'do-not-print-token',
            password: 'do-not-print-password',
            apiKey: 'do-not-print-key',
          },
        },
        'unit reminder setup',
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(Error);
    const message = (failure as Error).message;
    expect(message).toContain('HTTP 422');
    expect(message).toContain('VALIDATION_ERROR');
    expect(message).toContain('body.obligationId');
    expect(message).not.toContain('do-not-print-');
    expect(message).toContain('[REDACTED]');
  });

  it('returns the created reminder from a successful response', () => {
    expect(
      requireCreatedReminder(
        { status: 201, body: { success: true, data: { reminder: { id: 'reminder-1' } } } },
        'unit reminder setup',
      ),
    ).toEqual({ id: 'reminder-1' });
  });
});
