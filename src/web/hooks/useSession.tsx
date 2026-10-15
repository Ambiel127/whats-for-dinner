import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, setUnauthorizedListener } from '../lib';

/**
 * 会话状态是全局的唯一一件事（`.trellis/spec/frontend/state-management.md`）。
 *
 * 关键约束：
 * - cookie 是 `HttpOnly`，JS 读不到，因此这里只知道「上次请求是否成功」。
 * - 7 天滑动空闲过期只由**用户主动操作**延长；这里不设置任何
 *   `refetchInterval` 或 keep-alive 心跳。
 * - 任何请求 401 → 翻转为 `anonymous`，路由回到登录页。
 */

export type SessionState =
  | { status: 'unknown'; username: null }
  | { status: 'authenticated'; username: string }
  | { status: 'anonymous'; username: null };

type SessionContextValue = SessionState & {
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** 登录失败时展示的原因；成功后清空。 */
  error: string | null;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: () => api.auth.session(),
    // 不轮询：轮询会违反「只有用户主动操作才续期」的规则。
    staleTime: 0,
    retry: 1,
  });

  // 401 时立刻把界面切回登录态，而不是等下一次挂载查询。
  useEffect(() => {
    setUnauthorizedListener(() => {
      queryClient.setQueryData(['session'], {
        status: 'anonymous' as const,
        username: null,
        expiresAt: null,
      });
    });
    return () => setUnauthorizedListener(null);
  }, [queryClient]);

  const value = useMemo<SessionContextValue>(() => {
    const data = sessionQuery.data;
    const base: SessionState = !data
      ? { status: 'unknown', username: null }
      : data.status === 'authenticated'
        ? { status: 'authenticated', username: data.username ?? '' }
        : { status: 'anonymous', username: null };
    return {
      ...base,
      error,
      login: async (username, password) => {
        setError(null);
        try {
          await api.auth.login({ username, password });
        } catch (err) {
          const message = err instanceof Error ? err.message : '登录失败，请重试';
          setError(message);
          throw err;
        }
        // 登录成功后重新读会话，并让所有依赖会话的查询重新取数。
        await queryClient.invalidateQueries();
      },
      logout: async () => {
        setError(null);
        // 先服务端登出；失败也继续本地登出，避免用户卡在「看起来已退出但 cookie 还在」。
        try {
          await api.auth.logout();
        } catch {
          // 忽略：本地状态必须翻转。
        }
        // 不能用 queryClient.clear()：它会把仍挂载着的 session 查询从
        // 缓存中移除，之后没有活跃观察者，UI 不会重渲染并跳回登录页。
        // 直接写入 anonymous 再让其余查询失效。
        queryClient.setQueryData(['session'], {
          status: 'anonymous' as const,
          username: null,
          expiresAt: null,
        });
        // 让其余依赖会话的查询（库存/推荐）重新取数。
        await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
      },
    };
  }, [sessionQuery.data, error, queryClient]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession 必须在 SessionProvider 内使用');
  return ctx;
}
