import type { NextFunction, Request, Response } from 'express';
import { csrfProtection } from '../../src/middleware/csrf';
import { ApiError } from '../../src/utils/ApiError';
import { ACCESS_COOKIE_NAME, CSRF_COOKIE_NAME } from '../../src/utils/authCookies';

interface InvokeOptions {
  method?: string;
  cookie?: string;
  csrfHeader?: string;
  origin?: string;
}

function invoke(options: InvokeOptions): jest.Mock {
  const headers: Record<string, string | undefined> = {
    origin: options.origin,
    'x-csrf-token': options.csrfHeader,
  };
  const request = {
    method: options.method ?? 'POST',
    headers: { cookie: options.cookie },
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
  const next = jest.fn() as unknown as jest.Mock & NextFunction;
  csrfProtection(request, {} as Response, next);
  return next as jest.Mock;
}

const sessionCookie = `${ACCESS_COOKIE_NAME}=access-token; ${CSRF_COOKIE_NAME}=csrf-token-value`;

describe('csrfProtection', () => {
  it('exempts safe methods even with a session cookie and no token', () => {
    const next = invoke({ method: 'GET', cookie: sessionCookie });
    expect(next).toHaveBeenCalledWith();
  });

  it('rejects a cookie-authenticated write with no CSRF header', () => {
    const next = invoke({ cookie: sessionCookie });
    const error = next.mock.calls[0][0] as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.statusCode).toBe(403);
    expect(error.code).toBe('CSRF_TOKEN_INVALID');
  });

  it('rejects a mismatched CSRF header (same length, timing-safe path)', () => {
    const next = invoke({ cookie: sessionCookie, csrfHeader: 'csrf-token-WALUE' });
    const error = next.mock.calls[0][0] as ApiError;
    expect(error.statusCode).toBe(403);
    expect(error.code).toBe('CSRF_TOKEN_INVALID');
  });

  it('rejects a mismatched CSRF header of a different length', () => {
    const next = invoke({ cookie: sessionCookie, csrfHeader: 'short' });
    const error = next.mock.calls[0][0] as ApiError;
    expect(error.code).toBe('CSRF_TOKEN_INVALID');
  });

  it('accepts a header matching the CSRF cookie of a cookie-authenticated write', () => {
    const next = invoke({ cookie: sessionCookie, csrfHeader: 'csrf-token-value' });
    expect(next).toHaveBeenCalledWith();
  });

  it('compares URL-decoded cookie values', () => {
    const cookie = `${ACCESS_COOKIE_NAME}=access-token; ${CSRF_COOKIE_NAME}=abc%2Bdef%3D`;
    const next = invoke({ cookie, csrfHeader: 'abc+def=' });
    expect(next).toHaveBeenCalledWith();
  });

  it('leaves Bearer-style requests without an access cookie untouched', () => {
    const next = invoke({ cookie: undefined });
    expect(next).toHaveBeenCalledWith();
  });

  it('reads the tokens from the configured access/CSRF cookie names', () => {
    expect(CSRF_COOKIE_NAME).toMatch(/cg_csrf$/);
    expect(ACCESS_COOKIE_NAME).toMatch(/cg_access$/);
  });
});
