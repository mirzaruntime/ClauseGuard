import { create } from 'zustand';
import { authApi, clearCsrfToken } from '@/api';
import type { User } from '@/types/api';

interface AuthState {
  user: User | null;
  /** True while the initial session check (token -> /auth/me) is in flight. */
  isInitializing: boolean;
  isAuthenticated: boolean;

  initialize: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  clearSession: () => void;
  setUser: (user: User) => void;
}

/**
 * The only piece of state that genuinely needs to be global: who is signed
 * in. Everything else (lists, forms, filters) lives in component state or a
 * data hook, close to where it's used.
 */
export const useAuthStore = create<AuthState>((set) => {
  const clearSession = () => {
    clearCsrfToken();
    set({ user: null, isAuthenticated: false });
  };

  return ({
  user: null,
  isInitializing: true,
  isAuthenticated: false,

  initialize: async () => {
    try {
      const user = await authApi.me();
      set({ user, isAuthenticated: true, isInitializing: false });
    } catch {
      set({ user: null, isAuthenticated: false, isInitializing: false });
    }
  },

  login: async (email, password) => {
    const result = await authApi.login({ email, password });
    set({ user: result.user, isAuthenticated: true });
  },

  register: async (name, email, password) => {
    const result = await authApi.register({ name, email, password });
    set({ user: result.user, isAuthenticated: true });
  },

  logout: async () => {
    try {
      await authApi.logout();
    } catch {
      // Always clear local credentials even when the server cannot be reached.
    } finally {
      clearSession();
    }
  },

  clearSession,

  setUser: (user) => set({ user }),
  });
});
