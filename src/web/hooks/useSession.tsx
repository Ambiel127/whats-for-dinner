import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  advanceSessionGeneration,
  errorMessage,
  getSessionGeneration,
  isCurrentSessionGeneration,
} from '../lib/client';
import { api, setUnauthorizedListener } from '../lib';
import type { SessionResponse } from '../../shared/types';
import type { QueryClient } from '@tanstack/react-query';

export type SessionStatus =
  | 'unknown'
  | 'error'
  | 'authenticated'
  | 'anonymous'
  | 'loggingOut'
  | 'locallyLocked';

export type SessionState = {
  status: SessionStatus;
  username: string | null;
};

type SessionContextValue = SessionState & {
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  retrySession: () => Promise<void>;
  error: string | null;
};

const SessionContext = createContext<SessionContextValue | null>(null);

async function clearSensitiveQueries(queryClient: QueryClient): Promise<void> {
  await queryClient.cancelQueries();
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
}

function sessionUser(data: SessionResponse | undefined): string | null {
  return data?.status === 'authenticated' ? (data.username ?? '') : null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SessionStatus>('unknown');
  const [lookupEnabled, setLookupEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: async ({ signal }) => {
      const generation = getSessionGeneration();
      try {
        const response = await api.auth.session(signal);
        if (!isCurrentSessionGeneration(generation)) return response;
        setError(null);
        setStatus(response.status === 'authenticated' ? 'authenticated' : 'anonymous');
        return response;
      } catch (err) {
        if (isCurrentSessionGeneration(generation)) {
          setError('无法检查登录状态，请检查网络后重试');
          setStatus('error');
        }
        throw err;
      }
    },
    enabled: lookupEnabled,
    staleTime: 0,
    retry: false,
    networkMode: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
  });

  useEffect(() => {
    setUnauthorizedListener((requestGeneration) => {
      if (!isCurrentSessionGeneration(requestGeneration)) return;
      advanceSessionGeneration();
      setLookupEnabled(false);
      setError(null);
      setStatus('anonymous');
      queryClient.setQueryData(['session'], {
        status: 'anonymous' as const,
        username: null,
        expiresAt: null,
      });
      void clearSensitiveQueries(queryClient);
    });
    return () => setUnauthorizedListener(null);
  }, [queryClient]);

  const value = useMemo<SessionContextValue>(
    () => ({
      status,
      username: status === 'authenticated' ? sessionUser(sessionQuery.data) : null,
      error,
      login: async (username, password) => {
        const generation = advanceSessionGeneration();
        setLookupEnabled(false);
        setStatus('unknown');
        setError(null);
        await clearSensitiveQueries(queryClient);
        try {
          const response = await api.auth.login({ username, password });
          if (!isCurrentSessionGeneration(generation)) return;
          queryClient.setQueryData(['session'], response);
          setStatus(response.status === 'authenticated' ? 'authenticated' : 'anonymous');
        } catch (err) {
          if (isCurrentSessionGeneration(generation)) {
            setError(errorMessage(err));
            setStatus('anonymous');
          }
          throw err;
        }
      },
      logout: async () => {
        const generation = advanceSessionGeneration();
        setLookupEnabled(false);
        setStatus('loggingOut');
        setError(null);
        await clearSensitiveQueries(queryClient);
        try {
          const response = await api.auth.logout();
          if (!isCurrentSessionGeneration(generation)) return;
          queryClient.setQueryData(['session'], response);
          setStatus('anonymous');
        } catch {
          // A 401 already advances the generation and confirms this browser is
          // anonymous. Other failures lock this page without claiming the cookie
          // was revoked; the user can explicitly retry the logout request.
          if (!isCurrentSessionGeneration(generation)) return;
          setError('退出失败，本页已锁定，尚未确认服务端退出，请重试');
          setStatus('locallyLocked');
        }
      },
      retrySession: async () => {
        advanceSessionGeneration();
        setError(null);
        setStatus('unknown');
        await sessionQuery.refetch();
      },
    }),
    [error, queryClient, sessionQuery, status],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession 必须在 SessionProvider 内使用');
  return ctx;
}
