import { AsyncLocalStorage } from 'node:async_hooks';
import net from 'node:net';
import tls from 'node:tls';
import mongoose from 'mongoose';
import { parseApprovedTestDatabaseTarget } from './testDatabaseSafety';

const EXTERNAL_NETWORK_ERROR = 'External network access is disabled in Jest test processes';
const UNAPPROVED_MONGODB_ERROR = 'Unapproved MongoDB access is disabled in Jest test processes';
const DEFAULT_MONGODB_PORT = 27017;
const APPROVED_MONGODB_PORT = 27018;
const MONGODB_OPCODES = new Set([2004, 2013]);
const MONGODB_HEADER_LENGTH = 16;
const MAX_MONGODB_MESSAGE_LENGTH = 48 * 1024 * 1024;
const MAX_PROTOCOL_PREFIX_LENGTH = 128;
const MONGODB_HANDSHAKE_COMMANDS = new Set(['hello', 'isMaster', 'ismaster']);
interface GuardSharedState {
  pendingSocketWrites: WeakMap<object, { prefix: Buffer; writes: Array<() => unknown> }>;
  activeSocketWriteGuards: WeakSet<object>;
  approvedMongooseSockets: WeakSet<object>;
  approvedMongooseConnectionContext: AsyncLocalStorage<boolean>;
  approvedMongooseEndpoint: { host: string; port: number } | null;
  corePatchesInstalled: boolean;
}

const SHARED_STATE_KEY = Symbol.for('clauseguard.testNetworkGuard.state.v1');
const netWithSharedState = net as unknown as Record<symbol, GuardSharedState | undefined>;
const sharedGuardState: GuardSharedState = netWithSharedState[SHARED_STATE_KEY] ?? {
  pendingSocketWrites: new WeakMap(),
  activeSocketWriteGuards: new WeakSet(),
  approvedMongooseSockets: new WeakSet(),
  approvedMongooseConnectionContext: new AsyncLocalStorage<boolean>(),
  approvedMongooseEndpoint: null,
  corePatchesInstalled: false,
};
netWithSharedState[SHARED_STATE_KEY] = sharedGuardState;

const pendingSocketWrites = sharedGuardState.pendingSocketWrites;
const activeSocketWriteGuards = sharedGuardState.activeSocketWriteGuards;
const approvedMongooseSockets = sharedGuardState.approvedMongooseSockets;
const approvedMongooseConnectionContext = sharedGuardState.approvedMongooseConnectionContext;

function isMongoDriverCall(): boolean {
  return /node_modules[\\/]mongodb[\\/]/.test(new Error().stack ?? '');
}

function isLoopbackHost(hostValue: unknown): boolean {
  if (typeof hostValue !== 'string') return false;
  const host = hostValue.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1') return true;

  const octets = host.split('.');
  if (
    octets.length !== 4 ||
    octets.some((octet) => !/^(0|[1-9]\d{0,2})$/.test(octet) || Number(octet) > 255)
  ) {
    return false;
  }
  return octets[0] === '127';
}

interface NetworkTarget {
  hosts: unknown[];
  port: unknown;
}

interface NetworkOptions {
  host?: unknown;
  hostname?: unknown;
  path?: unknown;
  port?: unknown;
  socket?: unknown;
}

function isOptions(value: unknown): value is NetworkOptions {
  return typeof value === 'object' && value !== null;
}

function isBufferEncoding(value: string): value is BufferEncoding {
  return Buffer.isEncoding(value);
}

function getNetworkTarget(args: unknown[]): NetworkTarget | undefined {
  const first = args[0];
  const second = args[1];
  const trailingOptions = args.slice(1).find(isOptions);
  const optionHosts = (options?: NetworkOptions) => {
    const hosts: unknown[] = [];
    if (options?.host !== undefined) hosts.push(options.host);
    if (options?.hostname !== undefined) hosts.push(options.hostname);
    return hosts;
  };

  if (typeof first === 'number') {
    const options = trailingOptions;
    const hosts: unknown[] = typeof second === 'string' ? [second] : [];
    hosts.push(...optionHosts(options));
    return {
      hosts: hosts.length > 0 ? hosts : ['localhost'],
      port: options?.port ?? first,
    };
  }

  if (typeof first === 'string') {
    if (typeof second === 'number') {
      return { hosts: [first, ...optionHosts(trailingOptions)], port: second };
    }
    if (isOptions(second) && typeof second.path !== 'string' && second.port !== undefined) {
      return { hosts: [first, ...optionHosts(second)], port: second.port };
    }
    return undefined;
  }

  if (isOptions(first)) {
    if (typeof first.path === 'string') return undefined;
    if (first.socket && first.host === undefined && first.hostname === undefined && first.port === undefined) {
      return undefined;
    }
    const hosts = optionHosts(first);
    return {
      hosts: hosts.length > 0 ? hosts : ['localhost'],
      port: first.port,
    };
  }

  return undefined;
}

function normalizedLoopbackHost(hostValue: unknown): string {
  if (!isLoopbackHost(hostValue)) throw new Error(EXTERNAL_NETWORK_ERROR);
  return (hostValue as string).toLowerCase().replace(/^\[|\]$/g, '');
}

function assertLoopbackConnection(hostValues: unknown[], portValue: unknown): void {
  const hosts = hostValues.map(normalizedLoopbackHost);

  const port = typeof portValue === 'string' && /^\d+$/.test(portValue)
    ? Number(portValue)
    : portValue;
  if (port === DEFAULT_MONGODB_PORT) throw new Error(UNAPPROVED_MONGODB_ERROR);
  if (port !== APPROVED_MONGODB_PORT) return;

  const target = parseApprovedTestDatabaseTarget(
    process.env.TEST_MONGODB_URI,
    process.env.TEST_MONGODB_APPROVED_TARGET,
  );
  if (port !== target.port || hosts.some((host) => host !== target.host)) {
    throw new Error(UNAPPROVED_MONGODB_ERROR);
  }
}

type MongoHandshakeStatus = 'incomplete' | 'ordinary' | 'mongo';

function getMongoHandshakeStatus(prefix: Buffer): MongoHandshakeStatus {
  if (prefix.length === 0) return 'incomplete';
  if (prefix.length < 4) {
    let minimumLength = 0;
    for (let index = 0; index < prefix.length; index += 1) {
      minimumLength += prefix[index] * (2 ** (index * 8));
    }
    const maximumLength = minimumLength + (2 ** ((4 - prefix.length) * 8) - 1) * (2 ** (prefix.length * 8));
    return maximumLength < MONGODB_HEADER_LENGTH || minimumLength > MAX_MONGODB_MESSAGE_LENGTH
      ? 'ordinary'
      : 'incomplete';
  }
  const messageLength = prefix.readInt32LE(0);
  if (messageLength < MONGODB_HEADER_LENGTH || messageLength > MAX_MONGODB_MESSAGE_LENGTH) {
    return 'ordinary';
  }
  if (prefix.length < MONGODB_HEADER_LENGTH) return 'incomplete';

  const opcode = prefix.readInt32LE(12);
  if (!MONGODB_OPCODES.has(opcode)) {
    return 'ordinary';
  }

  let documentOffset: number;
  if (opcode === 2013) {
    if (prefix.length < 21) return 'incomplete';
    if (prefix[20] !== 0) return 'ordinary';
    documentOffset = 21;
  } else {
    const namespaceEnd = prefix.indexOf(0, 20);
    if (namespaceEnd < 0) {
      return prefix.length >= MAX_PROTOCOL_PREFIX_LENGTH ? 'ordinary' : 'incomplete';
    }
    const namespace = prefix.toString('utf8', 20, namespaceEnd);
    if (!namespace.endsWith('.$cmd')) return 'ordinary';
    documentOffset = namespaceEnd + 9;
  }

  if (documentOffset + 4 > prefix.length) return 'incomplete';
  const documentLength = prefix.readInt32LE(documentOffset);
  if (
    documentLength < 5 ||
    documentOffset + documentLength > messageLength
  ) {
    return 'ordinary';
  }

  const keyEnd = prefix.indexOf(0, documentOffset + 5);
  if (keyEnd < 0) {
    return prefix.length >= Math.min(MAX_PROTOCOL_PREFIX_LENGTH, documentOffset + documentLength)
      ? 'ordinary'
      : 'incomplete';
  }
  if (keyEnd >= documentOffset + documentLength) return 'ordinary';
  const commandName = prefix.toString('utf8', documentOffset + 5, keyEnd);
  return MONGODB_HANDSHAKE_COMMANDS.has(commandName) ? 'mongo' : 'ordinary';
}

function withMongoHandshakeGuard<T>(
  socket: { destroy(): unknown },
  chunk: unknown,
  encoding: string | undefined,
  write: () => T,
): T {
  if (activeSocketWriteGuards.has(socket)) return write();
  activeSocketWriteGuards.add(socket);
  try {
    let bytes: Buffer;
    try {
      if (Buffer.isBuffer(chunk)) {
        bytes = chunk;
      } else if (chunk instanceof Uint8Array) {
        bytes = Buffer.from(chunk);
      } else if (typeof chunk === 'string') {
        bytes = Buffer.from(chunk, encoding && isBufferEncoding(encoding) ? encoding : undefined);
      } else {
        return write();
      }
    } catch {
      return write();
    }

    if (bytes.length === 0) return write();

    const pending = pendingSocketWrites.get(socket);
    const previousPrefix = pending?.prefix ?? Buffer.alloc(0);
    const prefixBytes = bytes.subarray(0, Math.max(0, MAX_PROTOCOL_PREFIX_LENGTH - previousPrefix.length));
    const prefix = previousPrefix.length === 0
      ? Buffer.from(prefixBytes)
      : Buffer.concat([previousPrefix, prefixBytes]);
    const status = getMongoHandshakeStatus(prefix);

    if (status === 'mongo') {
      if (approvedMongooseSockets.has(socket)) {
        pendingSocketWrites.delete(socket);
        return write();
      }
      pendingSocketWrites.delete(socket);
      socket.destroy();
      throw new Error(UNAPPROVED_MONGODB_ERROR);
    }

    if (status === 'incomplete' && prefix.length < MAX_PROTOCOL_PREFIX_LENGTH) {
      const writes = pending?.writes ?? [];
      writes.push(write);
      pendingSocketWrites.set(socket, { prefix, writes });
      return true as T;
    }

    pendingSocketWrites.delete(socket);
    if (pending) {
      for (const pendingWrite of pending.writes) pendingWrite();
    }
    return write();
  } finally {
    activeSocketWriteGuards.delete(socket);
  }
}

export function assertApprovedMongoTarget(uri: unknown): void {
  if (typeof uri !== 'string') {
    throw new Error(UNAPPROVED_MONGODB_ERROR);
  }

  const approvedTarget = parseApprovedTestDatabaseTarget(
    process.env.TEST_MONGODB_URI,
    process.env.TEST_MONGODB_APPROVED_TARGET,
  );
  const requestedTarget = parseApprovedTestDatabaseTarget(
    uri,
    process.env.TEST_MONGODB_APPROVED_TARGET,
  );
  if (requestedTarget.uri !== approvedTarget.uri) {
    throw new Error(UNAPPROVED_MONGODB_ERROR);
  }
}

function assertLoopbackConnectionArgs(args: unknown[]): void {
  const target = getNetworkTarget(args);
  if (target) assertLoopbackConnection(target.hosts, target.port);
}

const MONGOOSE_PATCH_MARKER = Symbol.for('clauseguard.testNetworkGuard.mongoosePatched.v1');
const mongooseConnectionPrototype = mongoose.Connection.prototype as unknown as Record<symbol, unknown>;
if (!mongooseConnectionPrototype[MONGOOSE_PATCH_MARKER]) {
  mongooseConnectionPrototype[MONGOOSE_PATCH_MARKER] = true;
  const originalMongooseOpenUri = mongoose.Connection.prototype.openUri;
  mongoose.Connection.prototype.openUri = function guardedMongooseOpenUri(...args) {
    assertApprovedMongoTarget(args[0]);
    const approvedTarget = parseApprovedTestDatabaseTarget(
      process.env.TEST_MONGODB_URI,
      process.env.TEST_MONGODB_APPROVED_TARGET,
    );
    sharedGuardState.approvedMongooseEndpoint = { host: approvedTarget.host, port: approvedTarget.port };
    return approvedMongooseConnectionContext.run(true, () =>
      originalMongooseOpenUri.apply(this, args),
    );
  };
}

const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
  let url: URL;
  try {
    const inputUrl = typeof input === 'string' || input instanceof URL
      ? input
      : (input as { url?: unknown }).url;
    if (typeof inputUrl !== 'string' && !(inputUrl instanceof URL)) throw new Error();
    url = new URL(inputUrl);
  } catch {
    return Promise.reject(new Error(EXTERNAL_NETWORK_ERROR));
  }
  try {
    assertLoopbackConnection([url.hostname], url.port);
  } catch (error) {
    return Promise.reject(error);
  }
  return originalFetch(input, init);
}) as typeof fetch;

if (!sharedGuardState.corePatchesInstalled) {
sharedGuardState.corePatchesInstalled = true;
const originalSocketConnect = net.Socket.prototype.connect;
const socketPrototype = net.Socket.prototype as unknown as {
  connect: (...args: unknown[]) => net.Socket;
  write: (...args: unknown[]) => boolean;
};
const originalSocketWrite = net.Socket.prototype.write;
socketPrototype.write = function guardedSocketWrite(
  this: net.Socket,
  ...args: unknown[]
): boolean {
  return withMongoHandshakeGuard(
    this,
    args[0],
    typeof args[1] === 'string' ? args[1] : undefined,
    () => Reflect.apply(originalSocketWrite, this, args) as boolean,
  );
};
socketPrototype.connect = function guardedSocketConnect(...args: unknown[]): net.Socket {
  const target = getNetworkTarget(args);
  if (target) assertLoopbackConnection(target.hosts, target.port);
  const socket = Reflect.apply(originalSocketConnect, this, args) as net.Socket;
  const port = typeof target?.port === 'string' && /^\d+$/.test(target.port)
    ? Number(target.port)
    : target?.port;
  const loopbackTarget = Boolean(target?.hosts.length) && target!.hosts.every(isLoopbackHost);
  const initialApprovedSocket =
    approvedMongooseConnectionContext.getStore() === true &&
    (port === APPROVED_MONGODB_PORT || port === undefined) &&
    (!target?.hosts.length || loopbackTarget);
  const approvedEndpoint = sharedGuardState.approvedMongooseEndpoint;
  const monitorApprovedSocket =
    isMongoDriverCall() &&
    approvedEndpoint !== null &&
    port === approvedEndpoint.port &&
    Boolean(target?.hosts.length) &&
    target!.hosts.every(
      (host) =>
        isLoopbackHost(host) &&
        (host as string).toLowerCase().replace(/^\[|\]$/g, '') === approvedEndpoint?.host,
    );
  if (initialApprovedSocket || monitorApprovedSocket) {
    approvedMongooseSockets.add(socket);
  }
  return socket;
};

const mutableNet = net as unknown as {
  connect: (...args: unknown[]) => net.Socket;
  createConnection: (...args: unknown[]) => net.Socket;
};
const originalNetConnect = net.connect;
const originalNetCreateConnection = net.createConnection;

function isApprovedMongooseDriverTarget(target: NetworkTarget | undefined): boolean {
  const approvedEndpoint = sharedGuardState.approvedMongooseEndpoint;
  const port = typeof target?.port === 'string' && /^\d+$/.test(target.port)
    ? Number(target.port)
    : target?.port;
  return Boolean(
    isMongoDriverCall() &&
      approvedEndpoint &&
      port === approvedEndpoint.port &&
      target?.hosts.length &&
      target.hosts.every(
        (host) =>
          isLoopbackHost(host) &&
          (host as string).toLowerCase().replace(/^\[|\]$/g, '') === approvedEndpoint?.host,
      ),
  );
}

mutableNet.connect = (...args) => {
  const target = getNetworkTarget(args);
  assertLoopbackConnectionArgs(args);
  const socket = Reflect.apply(originalNetConnect, net, args) as net.Socket;
  if (isApprovedMongooseDriverTarget(target)) approvedMongooseSockets.add(socket);
  return socket;
};
mutableNet.createConnection = (...args) => {
  const target = getNetworkTarget(args);
  assertLoopbackConnectionArgs(args);
  const socket = Reflect.apply(originalNetCreateConnection, net, args) as net.Socket;
  if (isApprovedMongooseDriverTarget(target)) approvedMongooseSockets.add(socket);
  return socket;
};

const mutableTls = tls as unknown as { connect: (...args: unknown[]) => tls.TLSSocket };
const originalTlsConnect = tls.connect;
mutableTls.connect = (...args) => {
  assertLoopbackConnectionArgs(args);
  return Reflect.apply(originalTlsConnect, tls, args) as tls.TLSSocket;
};
const tlsSocketPrototype = tls.TLSSocket.prototype as unknown as {
  write: (...args: unknown[]) => boolean;
};
const originalTlsSocketWrite = tlsSocketPrototype.write;
tlsSocketPrototype.write = function guardedTlsSocketWrite(
  this: tls.TLSSocket,
  ...args: unknown[]
): boolean {
  return withMongoHandshakeGuard(
    this,
    args[0],
    typeof args[1] === 'string' ? args[1] : undefined,
    () => Reflect.apply(originalTlsSocketWrite, tls, args) as boolean,
  );
};
}
