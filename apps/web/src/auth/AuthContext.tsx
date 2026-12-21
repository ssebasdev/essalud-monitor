import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { api } from '@/lib/api';
import type { PublicUser, RegisterInput } from '@/types/api';

export interface AuthContextValue {
  user: PublicUser | null;
  isLoading: boolean;
  login: (dni: string, password: string) => Promise<PublicUser>;
  register: (payload: RegisterInput) => Promise<PublicUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<PublicUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const me = await api.get<PublicUser>('/api/auth/me', controller.signal);
        if (!controller.signal.aborted) {
          setUser(me);
        }
      } catch {
        // 401 significa "sin sesión": no es un error global que mostrar.
        if (!controller.signal.aborted) {
          setUser(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, []);

  const refresh = useCallback(async (): Promise<PublicUser | null> => {
    try {
      const me = await api.get<PublicUser>('/api/auth/me');
      setUser(me);
      return me;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  const login = useCallback(
    async (dni: string, password: string): Promise<PublicUser> => {
      const logged = await api.post<PublicUser>('/api/auth/login', { dni, password });
      queryClient.clear();
      setUser(logged);
      return logged;
    },
    [queryClient],
  );

  const register = useCallback(
    async (payload: RegisterInput): Promise<PublicUser> => {
      const created = await api.post<PublicUser>('/api/auth/register', payload);
      queryClient.clear();
      setUser(created);
      return created;
    },
    [queryClient],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await api.post<void>('/api/auth/logout');
    } catch {
      // Aunque el servidor falle, la sesión local se descarta.
    } finally {
      setUser(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, isLoading, login, register, logout, refresh }),
    [user, isLoading, login, register, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (context === null) {
    throw new Error('useAuth debe usarse dentro de AuthProvider.');
  }
  return context;
}

/** Ruta de inicio según el rol del usuario autenticado. */
export function homePathFor(user: PublicUser | null): string {
  if (user === null) {
    return '/login';
  }
  return user.role === 'admin' ? '/admin/usuarios' : '/app/monitoreo';
}
