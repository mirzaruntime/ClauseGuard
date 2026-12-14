import { apiClient } from './client';
import type { ApiSuccess, AuthResult, RegisterRequest, LoginRequest, UpdateProfileRequest, ChangePasswordRequest, User } from '@/types/api';

export const authApi = {
  async forgotPassword(email: string): Promise<void> {
    await apiClient.post<ApiSuccess<null>>('/auth/forgot-password', { email });
  },

  async resetPassword(payload: { token: string; password: string }): Promise<void> {
    await apiClient.post<ApiSuccess<null>>('/auth/reset-password', payload);
  },

  async register(payload: RegisterRequest): Promise<AuthResult> {
    const { data } = await apiClient.post<ApiSuccess<AuthResult>>('/auth/register', payload);
    return data.data;
  },

  async login(payload: LoginRequest): Promise<AuthResult> {
    const { data } = await apiClient.post<ApiSuccess<AuthResult>>('/auth/login', payload);
    return data.data;
  },

  async me(): Promise<User> {
    // An empty session is normal during application startup and must not be
    // treated as a global post-login authorization failure.
    const response = await apiClient.get<ApiSuccess<{ user: User }>>('/auth/me', {
      validateStatus: (status) => status === 200 || status === 401,
    });
    if (response.status === 401) throw new Error('No active session');
    const { data } = response;
    return data.data.user;
  },

  async logout(): Promise<void> {
    // A 401 means the current token is already invalid. Resolve it here so the
    // global unauthorized handler does not recursively attempt logout.
    const response = await apiClient.post<ApiSuccess<null>>('/auth/logout', null, {
      validateStatus: (status) => status === 200 || status === 401,
    });
    if (response.status !== 200 && response.status !== 401) {
      throw new Error('Server-side logout could not be confirmed');
    }
  },

  async updateProfile(payload: UpdateProfileRequest): Promise<User> {
    const { data } = await apiClient.patch<ApiSuccess<{ user: User }>>('/users/me', payload);
    return data.data.user;
  },

  async changePassword(payload: ChangePasswordRequest): Promise<void> {
    await apiClient.post<ApiSuccess<null>>('/users/me/password', payload);
  },
};
