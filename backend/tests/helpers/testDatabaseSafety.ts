export interface ApprovedTestDatabaseTarget {
  readonly uri: string;
  readonly host: '127.0.0.1';
  readonly port: number;
  readonly databaseName: string;
  readonly identity: string;
}

export interface TestConnectionIdentity {
  readonly readyState: number;
  readonly host?: string;
  readonly port?: number;
  readonly db?: {
    readonly databaseName?: unknown;
    readonly client?: unknown;
  } | null;
}

const DATABASE_NAME_PATTERN =
  /^clauseguard_test_phase1_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRODUCTION_NAME_PATTERN = /(^|[_-])(prod|production|stage|staging|live)([_-]|$)/i;
const APPROVED_TEST_HOST = '127.0.0.1';
const APPROVED_TEST_PORT = 27018;
const APPROVED_TEST_DATABASE_NAME =
  'clauseguard_test_phase1_11917dae-114a-432b-8140-aec62de5e8c5';

function fail(message: string): never {
  // Messages are intentionally limited to fixed text. Never include a URI,
  // username, password, query string, or other connection detail.
  throw new Error(`Unsafe test MongoDB configuration: ${message}`);
}

function normalizeHost(host: string): string {
  const normalized = host.toLowerCase();
  return normalized.startsWith('[') && normalized.endsWith(']')
    ? normalized.slice(1, -1)
    : normalized;
}

export function parseApprovedTestDatabaseTarget(
  uriValue: string | undefined,
  approvedIdentity: string | undefined,
): ApprovedTestDatabaseTarget {
  if (!uriValue?.trim()) fail('TEST_MONGODB_URI must be supplied explicitly');

  let parsed: URL;
  try {
    parsed = new URL(uriValue);
  } catch {
    return fail('TEST_MONGODB_URI is malformed');
  }

  if (parsed.protocol !== 'mongodb:') {
    fail('only mongodb:// loopback URIs are allowed');
  }
  if (parsed.hash) fail('URI fragments are not allowed');

  const host = normalizeHost(parsed.hostname);
  if (host !== APPROVED_TEST_HOST) {
    fail('the MongoDB host must be the approved IPv4 loopback address');
  }

  const port = Number(parsed.port);
  if (!parsed.port || port !== APPROVED_TEST_PORT) {
    fail('the MongoDB port must be the approved port 27018');
  }

  const directConnectionOptions = [...parsed.searchParams.entries()]
    .filter(([name]) => name.toLowerCase() === 'directconnection');
  if (directConnectionOptions.length !== 1 || directConnectionOptions[0]?.[1] !== 'true') {
    fail('exactly one directConnection=true option is required to prevent replica-set host discovery');
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  } catch {
    return fail('the database name is malformed');
  }

  if (!databaseName || databaseName.includes('/')) {
    fail('a single database name is required');
  }
  if (PRODUCTION_NAME_PATTERN.test(databaseName)) {
    fail('production-like database names are forbidden');
  }
  if (!DATABASE_NAME_PATTERN.test(databaseName)) {
    fail('the database name must match clauseguard_test_phase1_<UUIDv4>');
  }
  if (databaseName !== APPROVED_TEST_DATABASE_NAME) {
    fail('the MongoDB database must be the approved ClauseGuard test database');
  }

  const identity = `${host}:${port}/${databaseName}`;
  if (!approvedIdentity?.trim() || approvedIdentity !== identity) {
    fail('TEST_MONGODB_APPROVED_TARGET must exactly match the URI host, port, and database name');
  }

  return { uri: uriValue, host, port, databaseName, identity };
}

export function assertApprovedTestConnection(
  connection: TestConnectionIdentity,
  target: ApprovedTestDatabaseTarget,
): void {
  if (
    target.host !== APPROVED_TEST_HOST ||
    target.port !== APPROVED_TEST_PORT ||
    target.databaseName !== APPROVED_TEST_DATABASE_NAME
  ) {
    fail('the test target must match the exact approved ClauseGuard test database');
  }
  if (connection.readyState !== 1) {
    fail('the Mongoose connection is not open');
  }

  const connectedHost = typeof connection.host === 'string' ? normalizeHost(connection.host) : '';
  const connectedPort = connection.port;
  const driverDatabase = connection.db;
  if (!driverDatabase || typeof driverDatabase !== 'object') {
    fail('the MongoDB driver database metadata is unavailable');
  }
  if (typeof driverDatabase.databaseName !== 'string' || !driverDatabase.databaseName) {
    fail('the MongoDB driver database name is unavailable');
  }

  const driverClient = driverDatabase.client as {
    topology?: { description?: { servers?: ReadonlyMap<string, { address?: string }> } };
  } | undefined;
  const servers = driverClient?.topology?.description?.servers;
  if (!(servers instanceof Map) || servers.size !== 1) {
    fail('the MongoDB driver server metadata is unavailable or ambiguous');
  }
  const [server] = servers.values();
  if (!server || typeof server.address !== 'string') {
    fail('the MongoDB driver server address is unavailable');
  }

  let driverHost: string;
  let driverPort: number;
  try {
    const parsedAddress = new URL(`mongodb://${server.address}`);
    driverHost = normalizeHost(parsedAddress.hostname);
    driverPort = Number(parsedAddress.port);
    if (!parsedAddress.port || (parsedAddress.pathname !== '' && parsedAddress.pathname !== '/') || parsedAddress.username || parsedAddress.password) {
      fail('the MongoDB driver server address is malformed');
    }
  } catch {
    return fail('the MongoDB driver server address is malformed');
  }

  if (connectedHost !== target.host) fail('the connected host does not match the approved target');
  if (connectedPort !== target.port) fail('the connected port does not match the approved target');
  if (driverHost !== target.host) fail('the MongoDB driver host does not match the approved target');
  if (driverPort !== target.port) fail('the MongoDB driver port does not match the approved target');
  if (driverDatabase.databaseName !== target.databaseName) {
    fail('the connected database does not match the approved target');
  }
}
