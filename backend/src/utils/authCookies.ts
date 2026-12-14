import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { env } from '../config/env';

export const ACCESS_COOKIE_NAME = env.isProduction ? '__Host-cg_access' : 'cg_access';
export const CSRF_COOKIE_NAME = env.isProduction ? '__Host-cg_csrf' : 'cg_csrf';

const cookieOptions = {
  path: '/',
  sameSite: env.AUTH_COOKIE_SAME_SITE,
  secure: env.isProduction || env.AUTH_COOKIE_SAME_SITE === 'none',
  maxAge: env.authCookieMaxAgeMs,
};

export function setAuthCookies(response: Response, accessToken: string): void {
  response.cookie(ACCESS_COOKIE_NAME, accessToken, {
    ...cookieOptions,
    httpOnly: true,
  });
  response.cookie(CSRF_COOKIE_NAME, randomBytes(32).toString('base64url'), {
    ...cookieOptions,
    httpOnly: false,
  });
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
