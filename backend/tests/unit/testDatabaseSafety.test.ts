import mongoose, { type Connection } from 'mongoose';
import { env } from '../../src/config/env';
import {
  clearTestDatabase,
  connectTestDatabase,
  dropApprovedTestDatabase,
  disconnectTestDatabase,
} from '../helpers/database';
import {
  assertApprovedTestConnection,
  parseApprovedTestDatabaseTarget,
} from '../helpers/testDatabaseSafety';

const uuid = '3f4a44cb-f17a-4ea1-b561-9f2de3eaa6bb';
const databaseName =
  'clauseguard_test_phase1_11917dae-114a-432b-8140-aec62de5e8c5';
const uri = `mongodb://127.0.0.1:27018/${databaseName}?directConnection=true`;
const identity = `127.0.0.1:27018/${databaseName}`;

function driverDb(address: string | undefined, name = databaseName) {
  const serverDescription = address === undefined ? {} : { address };
  return {
    databaseName: name,
    collections: jest.fn(),
    client: {
      topology: {
        description: {
          servers: new Map([['server', serverDescription]]),
        },
      },
    },
  };
}

function fakeConnection(overrides: Record<string, unknown> = {}) {
  const deleteMany = jest.fn().mockResolvedValue({ deletedCount: 0 });
  const collections = jest.fn().mockResolvedValue([{ deleteMany }]);
  const connection = {
    readyState: 1,
    host: '127.0.0.1',
    port: 27018,
    name: databaseName,
    db: {
      databaseName,
      collections,
      client: { topology: { description: { servers: new Map([['127.0.0.1:27018', { address: '127.0.0.1:27018' }]]) } } },
    },
    dropDatabase: jest.fn().mockResolvedValue(undefined),
    close: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return { connection: connection as unknown as Connection, collections, deleteMany };
}

describe('database integration test safety guard', () => {
  const oldTestUri = process.env.TEST_MONGODB_URI;
  const oldApprovedTarget = process.env.TEST_MONGODB_APPROVED_TARGET;

  beforeEach(() => {
    delete process.env.TEST_MONGODB_URI;
    delete process.env.TEST_MONGODB_APPROVED_TARGET;
  });

  afterAll(() => {
    if (oldTestUri === undefined) delete process.env.TEST_MONGODB_URI;
    else process.env.TEST_MONGODB_URI = oldTestUri;
    if (oldApprovedTarget === undefined) delete process.env.TEST_MONGODB_APPROVED_TARGET;
    else process.env.TEST_MONGODB_APPROVED_TARGET = oldApprovedTarget;
  });

  it('requires TEST_MONGODB_URI explicitly', () => {
    expect(() => parseApprovedTestDatabaseTarget(undefined, identity)).toThrow(
      /TEST_MONGODB_URI must be supplied explicitly/,
    );
  });

  it('rejects malformed URIs without echoing their contents', () => {
    const malformed = 'mongodb://private-user:private-password@[';
    try {
      parseApprovedTestDatabaseTarget(malformed, identity);
      throw new Error('expected malformed URI rejection');
    } catch (error) {
      expect((error as Error).message).toMatch(/malformed/);
      expect((error as Error).message).not.toContain('private-user');
      expect((error as Error).message).not.toContain('private-password');
    }
  });

  it('rejects a missing database name', () => {
    expect(() => parseApprovedTestDatabaseTarget(
      'mongodb://127.0.0.1:27018/?directConnection=true',
      identity,
    )).toThrow(/single database name/);
  });

  it('requires the complete disposable database naming convention', () => {
    expect(() => parseApprovedTestDatabaseTarget(
      'mongodb://127.0.0.1:27018/clauseguard-test?directConnection=true',
      '127.0.0.1:27018/clauseguard-test',
    )).toThrow(/clauseguard_test_phase1_<UUIDv4>/);
  });

  it('rejects production-like database names even if they contain the test prefix', () => {
    const productionName = `clauseguard_test_phase1_${uuid}_production`;
    expect(() => parseApprovedTestDatabaseTarget(
      `mongodb://127.0.0.1:27018/${productionName}?directConnection=true`,
      `127.0.0.1:27018/${productionName}`,
    )).toThrow(/production-like/);
  });

  it('rejects non-loopback hosts and non-direct connections', () => {
    expect(() => parseApprovedTestDatabaseTarget(
      `mongodb://db.example.com:27018/${databaseName}?directConnection=true`,
      `db.example.com:27018/${databaseName}`,
    )).toThrow(/loopback/);
    expect(() => parseApprovedTestDatabaseTarget(
      `mongodb://127.0.0.1:27018/${databaseName}`,
      identity,
    )).toThrow(/exactly one directConnection=true/);
    expect(() => parseApprovedTestDatabaseTarget(
      `mongodb://127.0.0.1:27018/${databaseName}?directConnection=false`,
      identity,
    )).toThrow(/exactly one directConnection=true/);
  });

  it('rejects port 27017 and any other port', () => {
    expect(() => parseApprovedTestDatabaseTarget(
      `mongodb://127.0.0.1:27017/${databaseName}?directConnection=true`,
      `127.0.0.1:27017/${databaseName}`,
    )).toThrow(/approved port 27018/);
    expect(() => parseApprovedTestDatabaseTarget(
      `mongodb://127.0.0.1:27019/${databaseName}?directConnection=true`,
      `127.0.0.1:27019/${databaseName}`,
    )).toThrow(/approved port 27018/);
  });

  it('accepts a case-insensitive directConnection option name', () => {
    const uriWithUppercaseOption = `mongodb://127.0.0.1:27018/${databaseName}?DIRECTCONNECTION=true`;
    expect(parseApprovedTestDatabaseTarget(uriWithUppercaseOption, identity)).toEqual({
      uri: uriWithUppercaseOption,
      host: '127.0.0.1',
      port: 27018,
      databaseName,
      identity,
    });
  });

  it.each([
    `directConnection=true&directConnection=true`,
    `directConnection=true&DIRECTCONNECTION=true`,
    `directConnection=false&directConnection=true`,
  ])('rejects duplicate or ambiguous directConnection options: %s', (query) => {
    expect(() => parseApprovedTestDatabaseTarget(
      `mongodb://127.0.0.1:27018/${databaseName}?${query}`,
      identity,
    )).toThrow(/exactly one directConnection=true/);
  });

  it('requires a separate exact target approval', () => {
    expect(() => parseApprovedTestDatabaseTarget(uri, `127.0.0.1:27018/${databaseName}-other`))
      .toThrow(/must exactly match/);
  });

  it('accepts a valid, explicitly approved loopback target', () => {
    expect(parseApprovedTestDatabaseTarget(uri, identity)).toEqual({
      uri,
      host: '127.0.0.1',
      port: 27018,
      databaseName,
      identity,
    });
  });

  it('rejects a Mongoose connection whose database name differs from approval', () => {
    const target = parseApprovedTestDatabaseTarget(uri, identity);
    const dbCollections = jest.fn();
    const { connection } = fakeConnection({
      db: {
        databaseName: 'clauseguard_test_phase1_wrong',
        collections: dbCollections,
        client: { topology: { description: { servers: new Map([['127.0.0.1:27018', { address: '127.0.0.1:27018' }]]) } } },
      },
    });
    expect(() => assertApprovedTestConnection(connection, target)).toThrow(/database does not match/);
  });

  it('rejects a Mongoose connection whose host differs from approval', () => {
    const target = parseApprovedTestDatabaseTarget(uri, identity);
    const { connection } = fakeConnection({ host: '192.168.0.10' });
    expect(() => assertApprovedTestConnection(connection, target)).toThrow(/host does not match/);
  });

  it.each([
    ['missing driver database', { db: undefined }],
    ['missing driver database name', { db: { ...driverDb('127.0.0.1:27018'), databaseName: undefined } }],
    ['missing driver host', { db: driverDb(undefined) }],
    ['missing driver port', { db: driverDb('127.0.0.1') }],
    ['mismatched driver host', { db: driverDb('192.168.0.10:27018') }],
    ['mismatched driver port', { db: driverDb('127.0.0.1:27019') }],
    ['missing Mongoose host', { host: undefined }],
    ['missing Mongoose port', { port: undefined }],
  ])('rejects %s', (_label, overrides) => {
    const target = parseApprovedTestDatabaseTarget(uri, identity);
    const { connection } = fakeConnection(overrides as Record<string, unknown>);
    expect(() => assertApprovedTestConnection(connection, target)).toThrow(/Unsafe test MongoDB configuration/);
  });

  it('does not clear collections when cleanup has no explicit approval', async () => {
    const { connection, collections, deleteMany } = fakeConnection();
    await expect(clearTestDatabase(connection)).rejects.toThrow(/TEST_MONGODB_URI must be supplied/);
    expect(collections).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('rejects forged targets at every destructive helper', async () => {
    process.env.TEST_MONGODB_URI = uri;
    process.env.TEST_MONGODB_APPROVED_TARGET = identity;
    const forgedTarget = {
      uri: 'mongodb://prod.example.com:27017/customer-production',
      host: 'prod.example.com',
      port: 27017,
      databaseName: 'customer-production',
      identity: 'prod.example.com:27017/customer-production',
    };
    const productionDriver = {
      databaseName: 'customer-production',
      collections: jest.fn().mockResolvedValue([{ deleteMany: jest.fn() }]),
      client: { topology: { description: { servers: new Map([['prod.example.com:27017', { address: 'prod.example.com:27017' }]]) } } },
    };
    const productionConnection = fakeConnection({
      host: 'prod.example.com',
      db: productionDriver,
    });
    const callWithUntrustedExtraArgument = (fn: (...args: never[]) => Promise<void>, conn: Connection) =>
      Reflect.apply(fn, undefined, [conn, forgedTarget]);

    await expect(callWithUntrustedExtraArgument(clearTestDatabase as (...args: never[]) => Promise<void>, productionConnection.connection))
      .rejects.toThrow(/connected host does not match|driver host does not match/);
    expect(productionDriver.collections).not.toHaveBeenCalled();

    await expect(callWithUntrustedExtraArgument(dropApprovedTestDatabase as (...args: never[]) => Promise<void>, productionConnection.connection))
      .rejects.toThrow(/connected host does not match|driver host does not match/);
    expect(productionConnection.connection.dropDatabase).not.toHaveBeenCalled();

    const disconnect = jest.spyOn(mongoose, 'disconnect').mockResolvedValue(undefined);
    await expect(callWithUntrustedExtraArgument(disconnectTestDatabase as (...args: never[]) => Promise<void>, productionConnection.connection))
      .rejects.toThrow(/connected host does not match|driver host does not match/);
    expect(productionConnection.connection.dropDatabase).not.toHaveBeenCalled();
    expect(productionConnection.connection.close).toHaveBeenCalledTimes(1);
    disconnect.mockRestore();
  });

  it('does not drop a database when the connected host or database is mismatched', async () => {
    const wrongHost = fakeConnection({ host: '192.168.0.10' });
    const disconnect = jest.spyOn(mongoose, 'disconnect').mockResolvedValue(undefined);

    process.env.TEST_MONGODB_URI = uri;
    process.env.TEST_MONGODB_APPROVED_TARGET = identity;
    await expect(disconnectTestDatabase(wrongHost.connection)).rejects.toThrow(/host does not match/);
    expect(wrongHost.connection.dropDatabase).not.toHaveBeenCalled();
    expect(wrongHost.connection.close).toHaveBeenCalledTimes(1);
    disconnect.mockRestore();

    const wrongDatabase = fakeConnection({
      db: {
        databaseName: 'clauseguard_test_phase1_wrong',
        collections: jest.fn(),
        client: { topology: { description: { servers: new Map([['127.0.0.1:27018', { address: '127.0.0.1:27018' }]]) } } },
      },
    });
    const disconnectAgain = jest.spyOn(mongoose, 'disconnect').mockResolvedValue(undefined);
    await expect(disconnectTestDatabase(wrongDatabase.connection)).rejects.toThrow(/database does not match/);
    expect(wrongDatabase.connection.dropDatabase).not.toHaveBeenCalled();
    disconnectAgain.mockRestore();
  });

  it('propagates database drop failures and still closes the test connection', async () => {
    const dropFailure = new Error('simulated test database drop failure');
    const { connection } = fakeConnection({ dropDatabase: jest.fn().mockRejectedValue(dropFailure) });
    const disconnect = jest.spyOn(mongoose, 'disconnect').mockResolvedValue(undefined);

    process.env.TEST_MONGODB_URI = uri;
    process.env.TEST_MONGODB_APPROVED_TARGET = identity;
    await expect(disconnectTestDatabase(connection)).rejects.toBe(dropFailure);
    expect(connection.close).toHaveBeenCalledTimes(1);
    disconnect.mockRestore();
  });

  it('does not attempt a Mongo connection when the explicit test URI is absent', async () => {
    process.env.MONGODB_URI = `mongodb://127.0.0.1:27018/${databaseName}`;
    const connect = jest.spyOn(mongoose, 'connect');

    await expect(connectTestDatabase()).rejects.toThrow(/TEST_MONGODB_URI must be supplied/);
    expect(connect).not.toHaveBeenCalled();
    connect.mockRestore();
    delete process.env.MONGODB_URI;
  });

  it('loads no MONGODB_URI from .env in test mode, so unit tests need no database', () => {
    expect(process.env.NODE_ENV).toBe('test');
    expect(env.MONGODB_URI).toBeUndefined();
  });
});
