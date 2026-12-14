import request from 'supertest';
import type { Express } from 'express';
import { setAiProvider } from '../../src/services/ai';
import type { AiProvider } from '../../src/services/ai';
import { logger } from '../../src/utils/logger';
import * as processingService from '../../src/services/processing.service';
import {
  recordLifecycleEvent,
} from './processingTestHooks';

export type ExtractionOperation =
  | 'contract status update'
  | 'stored document read'
  | 'PDF text extraction'
  | 'extraction metadata persistence';

export interface PdfParsingWarningDiagnostic {
  name: string;
  reason: string;
}

export interface TestActor {
  id: string;
  email: string;
  token: string;
  auth: () => string;
}

let counter = 0;

export async function registerActor(app: Express, name = 'Test User'): Promise<TestActor> {
  counter += 1;
  const email = `user${counter}.${Date.now()}@example.com`;

  const response = await request(app)
    .post('/api/auth/register')
    .send({ name, email, password: 'ValidPass123' });

  if (response.status !== 201) {
    throw new Error(`Failed to register test actor: ${JSON.stringify(response.body)}`);
  }

  const setCookies = response.headers['set-cookie'];
  const cookies = Array.isArray(setCookies)
    ? setCookies
    : typeof setCookies === 'string'
      ? [setCookies]
      : [];
  const accessCookie = cookies.find((cookie) => cookie.startsWith('cg_access='));
  if (!accessCookie) throw new Error('Test registration did not set the HttpOnly access cookie');
  const token = decodeURIComponent(accessCookie.slice('cg_access='.length).split(';', 1)[0]);
  return {
    id: response.body.data.user.id as string,
    email,
    token,
    auth: () => `Bearer ${token}`,
  };
}

/** Deterministic AI provider so contract processing never hits a real network. */
export function installStubAiProvider(obligations: unknown[] = defaultObligations): void {
  const provider: AiProvider = {
    name: 'stub',
    isConfigured: () => true,
    complete: async () => ({
      rawText: JSON.stringify({
        contractSummary: 'A stubbed services agreement.',
        parties: ['Acme Ltd', 'Globex Inc'],
        obligations,
      }),
      model: 'stub-model',
      provider: 'stub',
    }),
  };
  setAiProvider(provider);
}

export const defaultObligations = [
  {
    title: 'Deliver monthly report',
    description: 'The Supplier must deliver a written report each month.',
    sourceClause: 'The Supplier shall deliver a written report to the Customer each month.',
    deadline: '2027-01-31',
    noticePeriod: null,
    conditions: [],
    confidence: 0.88,
    explanation: 'A recurring reporting duty.',
  },
  {
    title: 'Pay invoices within 30 days',
    description: 'The Customer must pay each invoice within thirty days of receipt.',
    sourceClause: 'The Customer shall pay each invoice within thirty (30) days of receipt.',
    deadline: null,
    noticePeriod: '30 days',
    conditions: ['On receipt of a valid invoice'],
    confidence: 0.92,
    explanation: 'Late payment may trigger interest.',
  },
];

export interface ContractProcessingDiagnostic {
  operation: ExtractionOperation | 'processing failure';
  name: string;
  message: string;
  stack?: string;
  event?: 'contract.processing_failed' | 'contract.processing_unhandled';
  pdfWarning?: PdfParsingWarningDiagnostic;
}

export interface ContractProcessingTracker {
  track(contractId: string): void;
  registerCompletion(contractId: string, completion: Promise<void>): void;
  waitForCompletion(contractId: string): Promise<void>;
  waitForAll(): Promise<void>;
  getDiagnostic(contractId: string): ContractProcessingDiagnostic | undefined;
  restore(): void;
}

/** Captures test-owned processing promises and operation diagnostics. */
export function createContractProcessingTracker(): ContractProcessingTracker {
  const tracked = new Set<string>();
  const operations = new Map<number, Promise<void>>();
  const operationIdsByContract = new Map<string, number[]>();
  let nextOperationId = 0;
  const diagnostics = new Map<string, ContractProcessingDiagnostic>();
  const pdfWarnings = new Map<string, PdfParsingWarningDiagnostic>();

  function registerCompletion(contractId: string, completion: Promise<void>): void {
    const operationId = nextOperationId;
    nextOperationId += 1;
    const contractOperationIds = operationIdsByContract.get(contractId) ?? [];
    contractOperationIds.push(operationId);
    operationIdsByContract.set(contractId, contractOperationIds);
    tracked.add(contractId);
    operations.set(operationId, completion);

    // Mark the original Promise as observed without replacing its settlement;
    // every wait still consumes the original Promise and its original reason.
    void completion.then(
      () => undefined,
      () => undefined,
    );
    recordLifecycleEvent('processing.completion.observed', { contractId, operationId });
  }

  function throwIfFailures(
    results: PromiseSettledResult<void>[],
    missingContractIds: string[] = [],
  ): void {
    const failures: unknown[] = results
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map((result) => result.reason);
    failures.push(
      ...missingContractIds.map(
        (contractId) =>
          new Error(`No processing completion promise was registered for contract ${contractId}`),
      ),
    );

    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) {
      throw new AggregateError(failures, 'One or more contract processing operations failed');
    }
  }

  function captureDiagnostic(
    contractId: string,
    operation: ContractProcessingDiagnostic['operation'],
    error: unknown,
    event?: ContractProcessingDiagnostic['event'],
  ): void {
    if (diagnostics.has(contractId)) return;

    let name: string = typeof error;
    let message: string | undefined;
    let stack: string | undefined;
    if (typeof error === 'object' && error !== null) {
      const fields = error as { name?: unknown; message?: unknown; stack?: unknown };
      if (typeof fields.name === 'string') name = fields.name;
      if (typeof fields.message === 'string') message = fields.message;
      if (typeof fields.stack === 'string') stack = fields.stack;
    }
    if (message === undefined) message = error instanceof Error ? error.message : String(error);

    diagnostics.set(contractId, {
      operation,
      name,
      message,
      ...(stack ? { stack } : {}),
      ...(event ? { event } : {}),
    });
  }

  const originalError = logger.error.bind(logger);

  const originalEnqueue =
    jest.requireActual<typeof import('../../src/services/processing.service')>(
      '../../src/services/processing.service',
    ).enqueueContractProcessing;
  const enqueueSpy = jest
    .spyOn(processingService, 'enqueueContractProcessing')
    .mockImplementation((contractId: string) => {
      const completion = originalEnqueue(contractId);
      registerCompletion(contractId, completion);
      return completion;
    });

  const errorSpy = jest.spyOn(logger, 'error').mockImplementation((message, context) => {
    if (message === 'contract.processing_failed' || message === 'contract.processing_unhandled') {
      const contractId = context?.contractId;
      if (typeof contractId === 'string') {
        captureDiagnostic(
          contractId,
          'processing failure',
          context?.error,
          message,
        );
      }
    }
    originalError(message, context);
  });

  return {
    track(contractId) {
      tracked.add(contractId);
    },
    registerCompletion,
    async waitForCompletion(contractId) {
      tracked.add(contractId);
      const contractOperationIds = operationIdsByContract.get(contractId) ?? [];
      if (contractOperationIds.length === 0) {
        throw new Error(`No processing completion promise was registered for contract ${contractId}`);
      }

      recordLifecycleEvent('processing.wait.started', { contractId, scope: 'single' });
      const results = await Promise.allSettled(
        contractOperationIds.map((operationId) => {
          const completion = operations.get(operationId);
          if (!completion) {
            return Promise.reject(
              new Error(`Processing operation ${operationId} for contract ${contractId} was not retained`),
            );
          }
          return completion;
        }),
      );
      recordLifecycleEvent('processing.wait.settled', {
        contractId,
        scope: 'single',
        fulfilledCount: results.filter((result) => result.status === 'fulfilled').length,
        rejectedCount: results.filter((result) => result.status === 'rejected').length,
      });
      throwIfFailures(results);
    },
    async waitForAll() {
      const contractIds = [...tracked];
      const missingContractIds = contractIds.filter(
        (contractId) => (operationIdsByContract.get(contractId)?.length ?? 0) === 0,
      );
      const allOperations = [...operations.values()];
      recordLifecycleEvent('processing.wait.started', {
        contractIds,
        scope: 'all',
      });
      const results = await Promise.allSettled(
        allOperations,
      );
      recordLifecycleEvent('processing.wait.settled', {
        contractIds,
        scope: 'all',
        fulfilledCount: results.filter((result) => result.status === 'fulfilled').length,
        rejectedCount: results.filter((result) => result.status === 'rejected').length,
      });
      throwIfFailures(results, missingContractIds);
    },
    getDiagnostic(contractId) {
      const diagnostic = diagnostics.get(contractId);
      const pdfWarning = pdfWarnings.get(contractId);
      return diagnostic
        ? { ...diagnostic, ...(pdfWarning ? { pdfWarning } : {}) }
        : undefined;
    },
    restore() {
      enqueueSpy.mockRestore();
      errorSpy.mockRestore();
      tracked.clear();
      operations.clear();
      operationIdsByContract.clear();
      diagnostics.clear();
      pdfWarnings.clear();
    },
  };
}

export interface CreatedReminder {
  id: string;
  status?: string;
  attempts?: number;
}

type ReminderResponse = { status: number; body: unknown };

function redactDiagnosticValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactDiagnosticValue);
  if (typeof value !== 'object' || value === null) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      /token|password|secret|authorization|cookie|api.?key/i.test(key)
        ? '[REDACTED]'
        : redactDiagnosticValue(entry),
    ]),
  );
}

/** Requires a successful reminder response and reports a sanitized response on failure. */
export function requireCreatedReminder(
  response: ReminderResponse,
  context: string,
): CreatedReminder {
  const reminder = (response.body as { data?: { reminder?: CreatedReminder } } | null)?.data
    ?.reminder;

  if (response.status !== 201 || typeof reminder?.id !== 'string') {
    const body = JSON.stringify(redactDiagnosticValue(response.body)) ?? 'undefined';
    throw new Error(
      `${context}: expected HTTP 201 with data.reminder.id; received HTTP ${response.status}, body: ${body}`,
    );
  }

  return reminder;
}

interface ContractProcessingError {
  stage?: string;
  code?: string;
  message?: string;
}

interface ContractStatusResult {
  status: string;
  processingError?: ContractProcessingError;
}

/** Polls a contract until it leaves the in-flight states or the budget expires. */
async function pollForContractStatus(
  app: Express,
  actor: TestActor,
  contractId: string,
  timeoutMs: number,
): Promise<ContractStatusResult> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const response = await request(app)
      .get(`/api/contracts/${contractId}`)
      .set('Authorization', actor.auth());

    const status = response.body?.data?.contract?.status as string | undefined;
    if (status && !['uploaded', 'processing', 'analyzing'].includes(status)) {
      return {
        status,
        processingError: response.body?.data?.contract?.processingError,
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error('Timed out waiting for contract processing to finish');
}

/** Polls until processing is terminal, preserving the observed terminal status. */
export async function waitForContractStatus(
  app: Express,
  actor: TestActor,
  contractId: string,
  timeoutMs = 10_000,
): Promise<string> {
  const result = await pollForContractStatus(app, actor, contractId, timeoutMs);
  return result.status;
}

/** Polls for a specific contract status and explains processing failures. */
export async function waitForExpectedContractStatus(
  app: Express,
  actor: TestActor,
  contractId: string,
  expectedStatus: string,
  timeoutMs = 10_000,
): Promise<void> {
  const result = await pollForContractStatus(app, actor, contractId, timeoutMs);

  if (result.status === 'failed') {
    const error = result.processingError;
    throw new Error(
      `Contract ${contractId} processing failed (stage: ${error?.stage ?? 'unknown'}, ` +
        `code: ${error?.code ?? 'unknown'}): ${error?.message ?? 'No processing error details provided'}`,
    );
  }

  if (result.status !== expectedStatus) {
    throw new Error(
      `Contract ${contractId} reached status "${result.status}"; expected "${expectedStatus}"`,
    );
  }
}

/** Waits for both the expected persisted status and that contract's task promise. */
export async function waitForExpectedContractStatusAndCompletion(
  app: Express,
  actor: TestActor,
  contractId: string,
  expectedStatus: string,
  tracker: ContractProcessingTracker,
  timeoutMs = 10_000,
): Promise<void> {
  let statusError: unknown;
  try {
    await waitForExpectedContractStatus(app, actor, contractId, expectedStatus, timeoutMs);
  } catch (error) {
    statusError = error;
  }

  let completionError: unknown;
  try {
    await tracker.waitForCompletion(contractId);
  } catch (error) {
    completionError = error;
  }

  const failure = statusError ?? completionError;
  if (failure !== undefined) {
    const diagnostic = tracker.getDiagnostic(contractId);
    if (failure instanceof Error && diagnostic) {
      const addition = `\nContract processing diagnostic: ${JSON.stringify(diagnostic)}`;
      failure.message += addition;
      if (failure.stack) failure.stack += addition;
    }
    throw failure;
  }
}
