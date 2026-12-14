import { Types } from 'mongoose';
import { Contract } from '../../src/models/Contract';
import { ContractProcessingJob } from '../../src/models/ContractProcessingJob';
import {
  processAvailableContractJobs,
  queueContractProcessing,
} from '../../src/jobs/contract-processing.worker';
import {
  clearTestDatabase,
  connectTestDatabase,
  describeWithDb,
  disconnectTestDatabase,
} from '../helpers/database';

describeWithDb('durable contract processing queue', () => {
  beforeAll(async () => connectTestDatabase());
  afterEach(async () => clearTestDatabase());
  afterAll(async () => disconnectTestDatabase());

  async function createUploadedContract() {
    const ownerId = new Types.ObjectId();
    const contract = await Contract.create({
      ownerId,
      title: 'Queue recovery fixture',
      originalFileName: 'fixture.pdf',
      fileReference: `${ownerId.toString()}/fixture.pdf`,
      mimeType: 'application/pdf',
      fileSize: 100,
      checksum: 'a'.repeat(64),
      status: 'uploaded',
    });
    return contract;
  }

  it('persists one idempotent job and records expected terminal failures', async () => {
    const contract = await createUploadedContract();

    await queueContractProcessing(contract.id);
    const first = await ContractProcessingJob.findOne({ contractId: contract._id }).lean();
    expect(first).toMatchObject({ state: 'failed', attempts: 1, maxAttempts: 3 });
    expect((await Contract.findById(contract._id).lean())?.processingError).toMatchObject({
      code: 'AI_NOT_CONFIGURED',
      stage: 'analysis',
    });

    await queueContractProcessing(contract.id);
    const duplicate = await ContractProcessingJob.findOne({ contractId: contract._id }).lean();
    expect(duplicate?.attempts).toBe(1);
  });

  it('reclaims an expired worker lease and increments the durable attempt count', async () => {
    const contract = await createUploadedContract();
    await ContractProcessingJob.create({
      contractId: contract._id,
      state: 'running',
      attempts: 1,
      maxAttempts: 3,
      availableAt: new Date(0),
      lockedUntil: new Date(Date.now() - 1_000),
      lockToken: 'expired-worker-token',
    });

    await processAvailableContractJobs();

    const recovered = await ContractProcessingJob.findOne({ contractId: contract._id }).lean();
    expect(recovered).toMatchObject({ state: 'failed', attempts: 2 });
  });
});
