import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { AppRoutes } from './App';
import { SessionProvider } from './hooks/useSession';

/**
 * 测试用渲染脚手架。每个测试拿到**新的** QueryClient，
 * 避免缓存状态在测试之间泄漏。
 *
 * 测试一律走 `api.mock`（见各测试文件顶部的 `vi.mock`），
 * 不发任何真实网络请求。
 */
export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 0,
        retry: false,
        networkMode: 'always',
        refetchInterval: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: { retry: false, networkMode: 'always' },
    },
  });
}

export function TestProviders({
  children,
  client,
  initialPath = '/',
}: {
  children: ReactNode;
  client: QueryClient;
  initialPath?: string;
}) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <SessionProvider>{children}</SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** 渲染完整路由树 —— 用来断言登录后的跳转与受保护路由。 */
export function renderFullApp(client: QueryClient, initialPath = '/') {
  return (
    <TestProviders client={client} initialPath={initialPath}>
      <AppRoutes />
    </TestProviders>
  );
}
