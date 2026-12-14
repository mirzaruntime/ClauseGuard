import type { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { requireUser } from '../middleware/auth';
import { sendCreated, sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { clearAuthCookies, csrfCookieToken, setAuthCookies } from '../utils/authCookies';

export const register = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.register(req.body);
  const csrfToken = setAuthCookies(res, result.token);
  sendCreated(res, { user: result.user, csrfToken }, 'Account created successfully');
});

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.login(req.body);
  const csrfToken = setAuthCookies(res, result.token);
  sendSuccess(res, { user: result.user, csrfToken }, 'Signed in successfully');
});

export const forgotPassword = asyncHandler(async (req: Request, res: Response) => {
  await authService.requestPasswordReset(req.body);
  sendSuccess(
    res,
    null,
    'If an account exists with this email address and email delivery is available, a password reset link will be sent shortly.',
    202,
  );
});

export const resetPassword = asyncHandler(async (req: Request, res: Response) => {
  await authService.resetPassword(req.body);
  sendSuccess(res, null, 'Password updated successfully. Please sign in with your new password.');
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  const { user } = requireUser(req);
  const profile = await authService.getCurrentUser(user.id);
  // Echo the session's double-submit token so a cross-origin SPA (which cannot
  // read the API domain's cookies via document.cookie) can send it as a header.
  // The cookie itself remains the server-side authority the header is checked
  // against; Bearer-only clients simply receive null.
  sendSuccess(res, { user: profile, csrfToken: csrfCookieToken(req) ?? null });
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const { user } = requireUser(req);
  await authService.logout(user.id);
  clearAuthCookies(res);
  sendSuccess(res, null, 'Signed out successfully');
});
