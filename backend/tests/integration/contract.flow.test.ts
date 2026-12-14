import request from 'supertest';
import { createApp } from '../../src/app';
import {
  clearTestDatabase,
  connectTestDatabase,
  describeWithDb,
  disconnectTestDatabase,
} from '../helpers/database';
import {
  defaultObligations,
  createContractProcessingTracker,
  installStubAiProvider,
  registerActor,
  waitForExpectedContractStatusAndCompletion,
  waitForContractStatus,
  type TestActor,
} from '../helpers/api';
import { buildTestPdf } from '../helpers/pdf';
import { resetAiProvider, setAiProvider } from '../../src/services/ai';
import { UPLOAD_FIELD_NAME } from '../../src/middleware/upload';
import { ApiError } from '../../src/utils/ApiError';

const app = createApp();
let processingTracker: ReturnType<typeof createContractProcessingTracker> | undefined;

async function uploadContract(actor: TestActor, title = 'Services Agreement') {
  const upload = await request(app)
    .post('/api/contracts/upload')
    .set('Authorization', actor.auth())
    .field('title', title)
    .attach(UPLOAD_FIELD_NAME, buildTestPdf(), {
      filename: 'services-agreement.pdf',
      contentType: 'application/pdf',
    });

  const contractId = upload.body?.data?.contract?.id as string | undefined;
  if (contractId) processingTracker?.track(contractId);
  return upload;
}

describeWithDb('contract pipeline (database-backed)', () => {
  beforeAll(async () => connectTestDatabase());
  beforeEach(() => {
    processingTracker = createContractProcessingTracker();
    installStubAiProvider();
  });
  afterEach(async () => {
    try {
      await processingTracker?.waitForAll();
    } finally {
      try {
        resetAiProvider();
      } finally {
        processingTracker?.restore();
        processingTracker = undefined;
        await clearTestDatabase();
      }
    }
  });
  afterAll(async () => disconnectTestDatabase());

  it('uploads a contract, analyses it and leaves obligations awaiting review', async () => {
    const aiComplete = jest.fn(async () => ({
      rawText: JSON.stringify({
        contractSummary: 'A stubbed services agreement.',
        parties: ['Acme Ltd', 'Globex Inc'],
        obligations: defaultObligations,
      }),
      model: 'stub-model',
      provider: 'stub',
    }));
    setAiProvider({ name: 'stub', isConfigured: () => true, complete: aiComplete });

    const actor = await registerActor(app);
    const upload = await uploadContract(actor);

    expect(upload.status).toBe(201);
    expect(upload.body.data.contract.status).toBe('uploaded');
    expect(upload.body.data.disclaimer).toMatch(/not legal advice/i);
    // The internal storage key must never be exposed.
    expect(upload.body.data.contract).not.toHaveProperty('fileReference');

    const contractId = upload.body.data.contract.id as string;
    await waitForExpectedContractStatusAndCompletion(
      app,
      actor,
      contractId,
      'review',
      processingTracker!,
    );

    const details = await request(app)
      .get(`/api/contracts/${contractId}`)
      .set('Authorization', actor.auth());
    expect(details.body.data.contract.pageCount).toBe(1);
    expect(details.body.data.contract.extractedTextLength).toBeGreaterThan(200);
    expect(aiComplete).toHaveBeenCalledTimes(1);
    const obligations = await request(app)
      .get(`/api/obligations?contractId=${contractId}`)
      .set('Authorization', actor.auth());

    expect(obligations.status).toBe(200);
    expect(obligations.body.data.obligations).toHaveLength(2);
    // AI output is never auto-confirmed.
    for (const obligation of obligations.body.data.obligations) {
      expect(obligation.status).toBe('potential');
      expect(obligation.aiGenerated).toBe(true);
      expect(obligation.sourceClause).toEqual(expect.any(String));
    }
  });

  it('records a failure on the contract when the AI provider errors', async () => {
    setAiProvider({
      name: 'failing',
      isConfigured: () => true,
      complete: async () => {
        throw ApiError.serviceUnavailable('AI analysis timed out', 'AI_TIMEOUT');
      },
    });

    const actor = await registerActor(app);
    const upload = await uploadContract(actor);
    const contractId = upload.body.data.contract.id as string;

    const status = await waitForContractStatus(app, actor, contractId);
    await processingTracker?.waitForCompletion(contractId);
    expect(status).toBe('failed');

    const details = await request(app)
      .get(`/api/contracts/${contractId}`)
      .set('Authorization', actor.auth());

    try {
      expect(details.body.data.contract.processingError).toMatchObject({
        stage: 'analysis',
        code: 'AI_TIMEOUT',
        message: 'AI analysis timed out',
      });
    } catch (error) {
      const diagnostic = processingTracker?.getDiagnostic(contractId);
      if (error instanceof Error && diagnostic) {
        const addition = `\nContract processing diagnostic: ${JSON.stringify(diagnostic)}`;
        error.message += addition;
        if (error.stack) error.stack += addition;
      }
      throw error;
    }

    setAiProvider({
      name: 'recovered',
      isConfigured: () => true,
      complete: async () => ({
        rawText: JSON.stringify({
          contractSummary: 'Recovered services agreement.',
          parties: ['Acme Ltd'],
          obligations: defaultObligations,
        }),
        model: 'stub-model',
        provider: 'recovered',
      }),
    });

    const retry = await request(app)
      .post(`/api/contracts/${contractId}/retry`)
      .set('Authorization', actor.auth());
    expect(retry.status).toBe(200);
    expect(retry.body.data.contract.status).toBe('uploaded');

    await waitForExpectedContractStatusAndCompletion(
      app,
      actor,
      contractId,
      'review',
      processingTracker!,
    );

    const recoveredObligations = await request(app)
      .get(`/api/obligations?contractId=${contractId}`)
      .set('Authorization', actor.auth());
    expect(recoveredObligations.body.data.obligations).toHaveLength(defaultObligations.length);
    expect(recoveredObligations.body.data.obligations.every(
      (obligation: { status: string }) => obligation.status === 'potential',
    )).toBe(true);

    const repeatedRetry = await request(app)
      .post(`/api/contracts/${contractId}/retry`)
      .set('Authorization', actor.auth());
    expect(repeatedRetry.status).toBe(409);
    expect(repeatedRetry.body.code).toBe('CONTRACT_NOT_FAILED');
  });

  it('lists and paginates only the owner\u2019s contracts', async () => {
    const actor = await registerActor(app);
    await uploadContract(actor, 'Alpha Agreement');
    await uploadContract(actor, 'Beta Agreement');

    const response = await request(app)
      .get('/api/contracts?limit=1&page=1')
      .set('Authorization', actor.auth());

    expect(response.status).toBe(200);
    expect(response.body.data.contracts).toHaveLength(1);
    expect(response.body.pagination).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });
  });

  it('filters contracts by title search', async () => {
    const actor = await registerActor(app);
    await uploadContract(actor, 'Alpha Agreement');
    await uploadContract(actor, 'Beta Agreement');

    const response = await request(app)
      .get('/api/contracts?search=Alpha')
      .set('Authorization', actor.auth());

    expect(response.body.data.contracts).toHaveLength(1);
    expect(response.body.data.contracts[0].title).toBe('Alpha Agreement');
  });

  it('deletes a contract along with its obligations', async () => {
    const actor = await registerActor(app);
    const upload = await uploadContract(actor);
    const contractId = upload.body.data.contract.id as string;
    await waitForExpectedContractStatusAndCompletion(
      app,
      actor,
      contractId,
      'review',
      processingTracker!,
    );

    const deleted = await request(app)
      .delete(`/api/contracts/${contractId}`)
      .set('Authorization', actor.auth());
    expect(deleted.status).toBe(200);

    const after = await request(app)
      .get(`/api/obligations?contractId=${contractId}`)
      .set('Authorization', actor.auth());
    expect(after.body.data.obligations).toHaveLength(0);
  });

  it('rejects a malformed contract id', async () => {
    const actor = await registerActor(app);
    const response = await request(app)
      .get('/api/contracts/not-an-id')
      .set('Authorization', actor.auth());

    expect(response.status).toBe(422);
  });
});
