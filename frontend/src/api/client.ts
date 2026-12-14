import axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import type { ApiError as ApiErrorBody } from '@/types/api';

/**
 * Browser authentication uses an HttpOnly cookie. The readable CSRF cookie is
 * copied to a request header for state-changing API calls.
 *
 * Production serves the SPA and the API from different origins, so the
 * API-domain CSRF cookie is not visible to `document.cookie` on the SPA
 * origin. The backend therefore also returns the same double-submit token in
 * the login/register/`/auth/me` response bodies, which this module keeps in
 * memory and sends as `X-CSRF-Token`. The cookie read below remains the
 * fallback for same-origin deployments (local dev proxy, Playwright).
 */
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api';

export function csrfTokenFromCookieString(cookieString: string): string | null {
  const cookieNames = ['__Host-cg_csrf=', 'cg_csrf='];
  const entries = cookieString.split(';').map((part) => part.trim());
  for (const cookieName of cookieNames) {
    const entry = entries.find((part) => part.startsWith(cookieName));
    if (entry) {
      const raw = entry.slice(cookieName.length);
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

export function csrfCookieValue(): string | null {
  if (typeof document === 'undefined') return null;
  return csrfTokenFromCookieString(document.cookie);
}

let csrfTokenInMemory: string | null = null;

export function setCsrfToken(token: string | null | undefined): void {
  csrfTokenInMemory = token ? token : null;
}

export function clearCsrfToken(): void {
  csrfTokenInMemory = null;
}

export function currentCsrfToken(): string | null {
  return csrfTokenInMemory ?? csrfCookieValue();
}

/** Normalised, UI-friendly error shape. Every thrown error from this client is one of these. */
export class ApiRequestError extends Error {
  readonly status: number | null;
  readonly code: string | null;
  readonly details: ApiErrorBody['details'];
  readonly isNetworkError: boolean;

  constructor(options: {
    message: string;
    status: number | null;
    code: string | null;
    details?: ApiErrorBody['details'];
    isNetworkError?: boolean;
  }) {
    super(options.message);
    this.name = 'ApiRequestError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.isNetworkError = options.isNetworkError ?? false;
  }
}

/** Fired whenever a request fails auth (401) so the app can redirect to /login once, centrally. */
type UnauthorizedListener = () => void;
let unauthorizedListener: UnauthorizedListener | null = null;
export function onUnauthorized(listener: UnauthorizedListener): void {
  unauthorizedListener = listener;
}

export const apiClient: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  timeout: 30_000,
  withCredentials: true,
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const method = (config.method ?? 'get').toLowerCase();
  if (!['get', 'head', 'options'].includes(method)) {
    const csrfToken = currentCsrfToken();
    if (csrfToken) config.headers.set('X-CSRF-Token', csrfToken);
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiErrorBody>) => {
    if (!error.response) {
      return Promise.reject(
        new ApiRequestError({
          message: 'Could not reach the server. Check your connection and try again.',
          status: null,
          code: null,
          isNetworkError: true,
        }),
      );
    }

    const { status, data } = error.response;
    const code = data?.code ?? null;

    if (status === 401) {
      clearCsrfToken();
      if (unauthorizedListener) unauthorizedListener();
    }

    return Promise.reject(
      new ApiRequestError({
        message: data?.message ?? 'Something went wrong. Please try again.',
        status,
        code,
        details: data?.details,
      }),
    );
  },
);
