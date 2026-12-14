import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app';
import { env } from '../../src/config/env';
import {
  clearTestDatabase,
  connectTestDatabase,
  describeWithDb,
  disconnectTestDatabase,
} from '../helpers/database';

const app = createApp();

function accessToken(response: { headers: Record<string, unknown> }): string {
  const raw = response.headers['set-cookie'];
  const cookies = Array.isArray(raw) ? raw as string[] : typeof raw === 'string' ? [raw] : [];
  const cookie = cookies?.find((item) => item.startsWith('cg_access='));
  if (!cookie) throw new Error('Expected an HttpOnly authentication cookie');
  return decodeURIComponent(cookie.slice('cg_access='.length).split(';', 1)[0]);
}

function cookieHeader(response: { headers: Record<string, unknown> }): string {
  const raw = response.headers['set-cookie'];
  const cookies = Array.isArray(raw) ? raw as string[] : typeof raw === 'string' ? [raw] : [];
  return cookies
    .map((cookie) => cookie.split(';', 1)[0])
    .join('; ');
}

function csrfCookieValue(response: { headers: Record<string, unknown> }): string {
  const raw = response.headers['set-cookie'];
  const cookies = Array.isArray(raw) ? raw as string[] : typeof raw === 'string' ? [raw] : [];
  const cookie = cookies?.find((item) => /(?:^|;)[^=;]*cg_csrf=/.test(item) || item.includes('cg_csrf='));
  if (!cookie) throw new Error('Expected a CSRF authentication cookie');
  return decodeURIComponent(cookie.split('=', 2)[1].split(';', 1)[0]);
}

describeWithDb('authentication flow (database-backed)', () => {
  beforeAll(async () => connectTestDatabase());
  afterEach(async () => clearTestDatabase());
  afterAll(async () => disconnectTestDatabase());

  const credentials = { name: 'Ada Lovelace', email: 'ada@example.com', password: 'ValidPass123' };

  it('registers a user and sets an HttpOnly session without returning a token', async () => {
    const response = await request(app).post('/api/auth/register').send(credentials);

    expect(response.status).toBe(201);
    expect(response.body.data).not.toHaveProperty('token');
    expect(response.body.data.csrfToken).toBe(csrfCookieValue(response));
    expect(String(response.headers['set-cookie'])).toContain('HttpOnly');
    expect(String(response.headers['set-cookie'])).toContain('SameSite=Lax');
    expect(String(response.headers['set-cookie'])).toContain(
      `Max-Age=${Math.floor(env.authCookieMaxAgeMs / 1000)}`,
    );
    expect(response.body.data.user.email).toBe('ada@example.com');
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
    expect(JSON.stringify(response.body)).not.toContain(credentials.password);
  });

  it('prevents duplicate email registration', async () => {
    await request(app).post('/api/auth/register').send(credentials);
    const response = await request(app).post('/api/auth/register').send(credentials);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe('EMAIL_ALREADY_REGISTERED');
  });

  it('normalises email case on registration and login', async () => {
    await request(app).post('/api/auth/register').send(credentials);
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ADA@Example.COM', password: credentials.password });

    expect(response.status).toBe(200);
  });

  it('rejects a wrong password without revealing that the account exists', async () => {
    await request(app).post('/api/auth/register').send(credentials);

    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email: credentials.email, password: 'WrongPass123' });
    const unknownUser = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'WrongPass123' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    // Identical responses prevent account enumeration.
    expect(wrongPassword.body.message).toBe(unknownUser.body.message);
    expect(wrongPassword.body.code).toBe(unknownUser.body.code);
  });

  it('returns the current user for a valid token', async () => {
    const registered = await request(app).post('/api/auth/register').send(credentials);
    const token = accessToken(registered);

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.data.user.email).toBe('ada@example.com');
    expect(response.body.data.user).not.toHaveProperty('passwordHash');
  });

  it('authenticates from the HttpOnly cookie and requires a matching CSRF token for writes', async () => {
    const registered = await request(app).post('/api/auth/register').send(credentials);
    const cookies = cookieHeader(registered);
    const csrf = cookies.match(/(?:^|; )cg_csrf=([^;]+)/)?.[1];
    expect(csrf).toBeDefined();

    const current = await request(app).get('/api/auth/me').set('Cookie', cookies);
    expect(current.status).toBe(200);
    expect(current.body.data.csrfToken).toBe(decodeURIComponent(csrf!));

    const uploadWithoutToken = await request(app)
      .post('/api/contracts/upload')
      .set('Cookie', cookies);
    expect(uploadWithoutToken.status).toBe(403);
    expect(uploadWithoutToken.body.code).toBe('CSRF_TOKEN_INVALID');

    const uploadWithWrongToken = await request(app)
      .post('/api/contracts/upload')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', 'not-the-csrf-token');
    expect(uploadWithWrongToken.status).toBe(403);
    expect(uploadWithWrongToken.body.code).toBe('CSRF_TOKEN_INVALID');

    // A matching token passes CSRF (and auth), then fails only because no PDF
    // was attached to this request.
    const uploadWithToken = await request(app)
      .post('/api/contracts/upload')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', registered.body.data.csrfToken as string)
      .field('title', 'CSRF probe');
    expect(uploadWithToken.status).toBe(400);
    expect(uploadWithToken.body.code).toBe('FILE_REQUIRED');

    const deniedLogout = await request(app).post('/api/auth/logout').set('Cookie', cookies);
    expect(deniedLogout.status).toBe(403);
    expect(deniedLogout.body.code).toBe('CSRF_TOKEN_INVALID');

    const logout = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', decodeURIComponent(csrf!));
    expect(logout.status).toBe(200);
    expect(String(logout.headers['set-cookie'])).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  });

  it('rejects an expired cookie session', async () => {
    const registered = await request(app).post('/api/auth/register').send(credentials);
    const claims = jwt.decode(accessToken(registered)) as { sub: string; email: string };
    const expiredToken = jwt.sign(
      { email: claims.email, tokenVersion: 0 },
      env.JWT_SECRET,
      { issuer: 'clauseguard', subject: claims.sub, expiresIn: '-1s' },
    );
    const response = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `cg_access=${expiredToken}; cg_csrf=unused`);

    expect(response.status).toBe(401);
    expect(response.body.code).toBe('TOKEN_EXPIRED');
  });

  it('invalidates a token whose user no longer exists', async () => {
    const registered = await request(app).post('/api/auth/register').send(credentials);
    const token = accessToken(registered);

    await clearTestDatabase();

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(401);
  });

  it('changes a password and invalidates the old one', async () => {
    const registered = await request(app).post('/api/auth/register').send(credentials);
    const token = accessToken(registered);

    const changed = await request(app)
      .post('/api/users/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: credentials.password, newPassword: 'BrandNewPass456' });
    expect(changed.status).toBe(200);

    const oldSession = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(oldSession.status).toBe(401);

    const oldLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: credentials.email, password: credentials.password });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: credentials.email, password: 'BrandNewPass456' });
    expect(newLogin.status).toBe(200);
    const newSession = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken(newLogin)}`);
    expect(newSession.status).toBe(200);
  });

  it('refuses a password change with the wrong current password', async () => {
    const registered = await request(app).post('/api/auth/register').send(credentials);
    const token = accessToken(registered);

    const response = await request(app)
      .post('/api/users/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'NotThePassword1', newPassword: 'BrandNewPass456' });

    expect(response.status).toBe(401);

    const stillValid = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(stillValid.status).toBe(200);
  });

  it('server-side logout revokes the current token and requires reauthentication', async () => {
    const registered = await request(app).post('/api/auth/register').send(credentials);
    const token = accessToken(registered);

    const beforeLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(beforeLogout.status).toBe(200);

    const logout = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logout.status).toBe(200);

    const afterLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(afterLogout.status).toBe(401);

    const newLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: credentials.email, password: credentials.password });
    expect(newLogin.status).toBe(200);
    expect((await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken(newLogin)}`)).status).toBe(200);
  });
});
