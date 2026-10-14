import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import type { ReactNode } from 'react';
import { LoginScreen } from './screens/auth/LoginScreen';
import { HomeScreen } from './screens/home/HomeScreen';
import {
  HistoryScreen,
  InventoryScreen,
  RecommendScreen,
} from './screens/placeholder/PlaceholderScreens';
import { SessionProvider, useSession } from './hooks/useSession';
import { ROUTES } from './routes';

/**
 * `staleTime: 0` + 读操作 `retry: 1` 是项目级默认（`design.md` §4.4）：
 * 缓存的库存数字会直接产生错误推荐。
 *
 * `refetchInterval: false` 是硬约束，不是默认值：后台轮询会延长会话，
 * 违反「只有用户主动操作才续期」的规则。
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 0,
        retry: 1,
        refetchInterval: false,
        refetchOnWindowFocus: false,
      },
      mutations: {
        // 变更绝不自动重试：重试的扣减会扣两次。
        retry: false,
      },
    },
  });
}

const defaultQueryClient = createQueryClient();

export function RequireSession({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const location = useLocation();

  if (status === 'unknown') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-[14px] text-ink-muted">
        正在检查登录状态…
      </div>
    );
  }
  if (status === 'anonymous') {
    return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}

export function AnonymousOnly({ children }: { children: ReactNode }) {
  const { status } = useSession();
  if (status === 'authenticated') return <Navigate to={ROUTES.home} replace />;
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path={ROUTES.login}
        element={
          <AnonymousOnly>
            <LoginScreen />
          </AnonymousOnly>
        }
      />
      <Route
        path={ROUTES.home}
        element={
          <RequireSession>
            <HomeScreen />
          </RequireSession>
        }
      />
      <Route
        path={ROUTES.recommend}
        element={
          <RequireSession>
            <RecommendScreen />
          </RequireSession>
        }
      />
      <Route
        path={ROUTES.inventory}
        element={
          <RequireSession>
            <InventoryScreen />
          </RequireSession>
        }
      />
      <Route
        path={ROUTES.history}
        element={
          <RequireSession>
            <HistoryScreen />
          </RequireSession>
        }
      />
      <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
    </Routes>
  );
}

export function App({ client = defaultQueryClient }: { client?: QueryClient } = {}) {
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>
        <AppRoutes />
      </SessionProvider>
    </QueryClientProvider>
  );
}
