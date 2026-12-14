import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';
import { ACCESS_COOKIE_NAME, CSRF_COOKIE_NAME, cookieValue } from '../utils/authCookies';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

function originIsAllowed(origin: string): boolean {
  if (env.corsOrigins === '*') return !env.isProduction;
  try {
    return (env.corsOrigins as string[]).includes(new URL(origin).origin);
  } catch {
    return false;
  }
}

export function csrfProtection(request: Request, _response: Response, next: NextFunction): void {
  if (safeMethods.has(request.method)) return next();

  const origin = request.get('origin');
  if (origin && !originIsAllowed(origin)) {
    return next(ApiError.forbidden('Request origin is not allowed', 'CSRF_ORIGIN_REJECTED'));
  }

  // Cookie-authenticated state changes require a same-origin double-submit
  // token. Bearer clients remain supported and do not use ambient credentials.
  if (cookieValue(request, ACCESS_COOKIE_NAME)) {
    const cookieToken = cookieValue(request, CSRF_COOKIE_NAME);
    const headerToken = request.get('x-csrf-token');
    const cookieBytes = Buffer.from(cookieToken ?? '');
    const headerBytes = Buffer.from(headerToken ?? '');
    if (
      cookieBytes.length === 0 ||
      cookieBytes.length !== headerBytes.length ||
      !timingSafeEqual(cookieBytes, headerBytes)
    ) {
      return next(ApiError.forbidden('CSRF token is missing or invalid', 'CSRF_TOKEN_INVALID'));
    }
  }

  return next();
}
