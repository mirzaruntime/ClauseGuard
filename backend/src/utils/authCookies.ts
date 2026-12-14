import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { env } from '../config/env';

export const ACCESS_COOKIE_NAME = env.isProduction ? '__Host-cg_access' : 'cg_access';
export const CSRF_COOKIE_NAME = env.isProduction ? '__Host-cg_csrf' : 'cg_csrf';

const cookieOptions = {
  path: '/',
  sameSite: env.AUTH_COOKIE_SAME_SITE,
  secure: env.isProduction || env.AUTH_COOKIE_SAME_SITE === 'none',
  maxAge: env.authCookieMaxAgeMs,
};

export function setAuthCookies(response: Response, accessToken: string): string {
  const csrfToken = randomBytes(32).toString('base64url');
  response.cookie(ACCESS_COOKIE_NAME, accessToken, {
    ...cookieOptions,
    httpOnly: true,
  });
  response.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...cookieOptions,
    httpOnly: false,
  });
  return csrfToken;
}

export function cookieValue(request: Request, name: string): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** The double-submit token bound to the caller's session cookie, if any. */
export function csrfCookieToken(request: Request): string | undefined {
  return cookieValue(request, CSRF_COOKIE_NAME);
}

export function clearAuthCookies(response: Response): void {
  response.clearCookie(ACCESS_COOKIE_NAME, {
    path: '/',
    sameSite: env.AUTH_COOKIE_SAME_SITE,
    secure: env.isProduction || env.AUTH_COOKIE_SAME_SITE === 'none',
    httpOnly: true,
  });
  response.clearCookie(CSRF_COOKIE_NAME, {
    path: '/',
    sameSite: env.AUTH_COOKIE_SAME_SITE,
    secure: env.isProduction || env.AUTH_COOKIE_SAME_SITE === 'none',
  });
}
