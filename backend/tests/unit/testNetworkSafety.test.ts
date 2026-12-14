import net from 'node:net';
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import tls from 'node:tls';
import { assertApprovedMongoTarget } from '../helpers/testNetworkGuard';

const databaseName = 'clauseguard_test_phase1_11917dae-114a-432b-8140-aec62de5e8c5';
const approvedUri = `mongodb://127.0.0.1:27018/${databaseName}?directConnection=true`;
const approvedIdentity = `127.0.0.1:27018/${databaseName}`;

function mongoHelloMessage(): Buffer {
  const commandName = Buffer.from('hello\0');
  const bson = Buffer.alloc(4 + 1 + commandName.length + 4 + 1);
  bson.writeInt32LE(bson.length, 0);
  bson[4] = 0x10;
  commandName.copy(bson, 5);
  bson.writeInt32LE(1, 5 + commandName.length);

  const header = Buffer.alloc(21);
  const message = Buffer.concat([header, bson]);
  message.writeInt32LE(message.length, 0);
  message.writeInt32LE(2013, 12);
  message[20] = 0;
  return message;
}

describe('Jest outbound network guard', () => {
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

  it('rejects external fetch requests', async () => {
    await expect(fetch('https://api.resend.com/emails')).rejects.toThrow(
      /External network access is disabled/,
    );
  });

  it('blocks an unmocked configured password reset email request', async () => {
    const previousApiKey = process.env.RESEND_API_KEY;
    const previousEmailFrom = process.env.EMAIL_FROM;
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    process.env.RESEND_API_KEY = 'test-only-key';
    process.env.EMAIL_FROM = 'ClauseGuard <test@example.invalid>';

    try {
      let sendPasswordResetEmail: typeof import('../../src/services/email.service').sendPasswordResetEmail | undefined;
      jest.isolateModules(() => {
        ({ sendPasswordResetEmail } = jest.requireActual<typeof import('../../src/services/email.service')>(
          '../../src/services/email.service',
        ));
      });

      if (!sendPasswordResetEmail) throw new Error('Email service did not load');
      await expect(sendPasswordResetEmail({
        to: 'person@example.invalid',
        resetUrl: 'http://localhost:5173/reset-password?token=test-only',
      })).resolves.toBe(false);
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.resend.com/emails',
        expect.objectContaining({ method: 'POST' }),
      );
    } finally {
      fetchSpy.mockRestore();
      if (previousApiKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = previousApiKey;
      if (previousEmailFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = previousEmailFrom;
    }
  });

  it('rejects external raw sockets before a connection is attempted', () => {
    expect(() => net.connect({ host: 'example.com', port: 443 })).toThrow(
      /External network access is disabled/,
    );
  });

  it.each(['127.999.999.999', '127.1.2', '128.0.0.1'])(
    'rejects malformed or non-loopback IPv4 addresses before connecting: %s',
    (host) => {
      expect(() => net.connect({ host, port: 443 })).toThrow(
        /External network access is disabled/,
      );
    },
  );

  it('accepts only the explicitly approved MongoDB target in validation logic', () => {
    process.env.TEST_MONGODB_URI = approvedUri;
    process.env.TEST_MONGODB_APPROVED_TARGET = approvedIdentity;

    expect(() => assertApprovedMongoTarget(approvedUri)).not.toThrow();
  });

  it.each([
    `mongodb://127.0.0.1:27017/${databaseName}?directConnection=true`,
    `mongodb://127.0.0.1:27019/${databaseName}?directConnection=true`,
    `mongodb://127.0.0.1:27018/another_test_database?directConnection=true`,
    `mongodb://db.example.com:27018/${databaseName}?directConnection=true`,
  ])('rejects an unapproved MongoDB target without connecting: %s', (uri) => {
    process.env.TEST_MONGODB_URI = approvedUri;
    process.env.TEST_MONGODB_APPROVED_TARGET = approvedIdentity;

    expect(() => assertApprovedMongoTarget(uri)).toThrow();
  });

  it('rejects MongoDB port 27017 across TCP and TLS overloads before connecting', async () => {
    const socket = new net.Socket();
    const attempts = [
      () => Reflect.apply(net.connect, net, ['127.0.0.1', 27017]),
      () => net.connect(27017, '127.0.0.1'),
      () => net.connect({ host: '127.0.0.1', port: 27017 }),
      () => Reflect.apply(net.createConnection, net, ['127.0.0.1', 27017]),
      () => Reflect.apply(socket.connect, socket, ['127.0.0.1', 27017]),
      () => socket.connect(27017, '127.0.0.1'),
      () => socket.connect({ host: '127.0.0.1', port: 27017 }),
      () => Reflect.apply(tls.connect, tls, ['127.0.0.1', 27017]),
      () => tls.connect(27017, '127.0.0.1'),
      () => tls.connect(27017, '127.0.0.1', {}),
      () => tls.connect({ host: '127.0.0.1', port: 27017 }),
    ];

    try {
      for (const attempt of attempts) {
        expect(attempt).toThrow(/Unapproved MongoDB access is disabled/);
      }
    } finally {
      socket.destroy();
    }

    await expect(mongoose.connect(
      `mongodb://127.0.0.1:27017/${databaseName}?directConnection=true`,
    )).rejects.toThrow();
  });

  it('rejects the approved MongoDB port unless the exact target is configured', () => {
    expect(() => net.connect({ host: '127.0.0.1', port: 27018 })).toThrow();
  });

  it('blocks raw MongoDB hello messages on arbitrary local TCP and TLS sockets', () => {
    const message = mongoHelloMessage();
    const socket = new net.Socket();
    const tlsSocket = new tls.TLSSocket(new net.Socket());

    try {
      expect(() => socket.write(message)).toThrow(
        /Unapproved MongoDB access is disabled/,
      );
      expect(() => tlsSocket.write(message)).toThrow(
        /Unapproved MongoDB access is disabled/,
      );
      expect(socket.destroyed).toBe(true);
      expect(tlsSocket.destroyed).toBe(true);
    } finally {
      socket.destroy();
      tlsSocket.destroy();
    }
  });

  it('keeps raw MongoDB sockets blocked even when the Mongoose test target is approved', () => {
    process.env.TEST_MONGODB_URI = approvedUri;
    process.env.TEST_MONGODB_APPROVED_TARGET = approvedIdentity;
    const socket = new net.Socket();

    try {
      expect(() => socket.write(mongoHelloMessage())).toThrow(
        /Unapproved MongoDB access is disabled/,
      );
      expect(socket.destroyed).toBe(true);
    } finally {
      socket.destroy();
    }
  });

  it('rejects a MongoDB hello split across TCP writes before sending any handshake bytes', async () => {
    const server = net.createServer();
    const receivedChunks: Buffer[] = [];
    let acceptedSocket: net.Socket | undefined;
    server.on('connection', (socket) => {
      acceptedSocket = socket;
      socket.on('data', (chunk: Buffer) => receivedChunks.push(Buffer.from(chunk)));
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });

    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind TCP');
    const socket = net.connect(address.port, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      socket.once('error', reject);
      socket.once('connect', () => {
        socket.removeListener('error', reject);
        resolve();
      });
    });
    const message = mongoHelloMessage();

    try {
      expect(socket.write(message.subarray(0, 10))).toBe(true);
      expect(() => socket.write(message.subarray(10))).toThrow(
        /Unapproved MongoDB access is disabled/,
      );
      expect(socket.destroyed).toBe(true);
      await new Promise<void>((resolve) => {
        if (acceptedSocket?.destroyed) resolve();
        else acceptedSocket?.once('close', resolve);
      });
      expect(Buffer.concat(receivedChunks)).toHaveLength(0);
    } finally {
      socket.destroy();
      acceptedSocket?.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects a MongoDB hello split across TLS writes before sending any handshake bytes', async () => {
    const server = net.createServer();
    const receivedChunks: Buffer[] = [];
    let acceptedSocket: net.Socket | undefined;
    server.on('connection', (socket) => {
      acceptedSocket = socket;
      socket.on('data', (chunk: Buffer) => receivedChunks.push(Buffer.from(chunk)));
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });

    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind TCP');
    const transport = net.connect(address.port, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      transport.once('error', reject);
      transport.once('connect', () => {
        transport.removeListener('error', reject);
        resolve();
      });
    });
    const tlsSocket = new tls.TLSSocket(transport);
    const message = mongoHelloMessage();

    try {
      expect(tlsSocket.write(message.subarray(0, 10))).toBe(true);
      expect(() => tlsSocket.write(message.subarray(10))).toThrow(
        /Unapproved MongoDB access is disabled/,
      );
      expect(tlsSocket.destroyed).toBe(true);
      await new Promise<void>((resolve) => {
        if (acceptedSocket?.destroyed) resolve();
        else acceptedSocket?.once('close', resolve);
      });
      expect(Buffer.concat(receivedChunks)).toHaveLength(0);
    } finally {
      tlsSocket.destroy();
      transport.destroy();
      acceptedSocket?.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('allows ordinary local TCP traffic', async () => {
    const server = net.createServer((socket) => {
      socket.pipe(socket);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });

    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind TCP');
    const socket = net.connect(address.port, '127.0.0.1');
    try {
      await new Promise<void>((resolve, reject) => {
        socket.once('error', reject);
        socket.once('connect', () => {
          socket.removeListener('error', reject);
          resolve();
        });
      });
      const response = new Promise<Buffer>((resolve, reject) => {
        socket.once('data', (chunk: Buffer) => resolve(Buffer.from(chunk)));
        socket.once('error', reject);
      });
      expect(socket.write('ordinary-local-tcp')).toBe(true);
      await expect(response).resolves.toEqual(Buffer.from('ordinary-local-tcp'));
    } finally {
      socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('allows local HTTP traffic on a dynamically assigned test-server port', async () => {
    const server = createServer((_request, response) => response.end('local-test-server'));
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });

    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Test server did not bind TCP');
      if ([27017, 27018, 27019].includes(address.port)) {
        throw new Error('OS assigned a reserved MongoDB test port; no request was made');
      }

      const response = await fetch(`http://127.0.0.1:${address.port}`);
      await expect(response.text()).resolves.toBe('local-test-server');
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  });
});
