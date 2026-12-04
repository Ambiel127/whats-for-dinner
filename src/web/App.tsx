import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router';
import type { ReactNode } from 'react';
import { LoginScreen } from './screens/auth/LoginScreen';
import { HomeScreen } from './screens/home/HomeScreen';
import { ConsumeConfirmScreen } from './screens/consume/ConsumeConfirmScreen';
import { ConsumeHistoryScreen } from './screens/consume/ConsumeHistoryScreen';
import { InventoryFormScreen } from './screens/inventory/InventoryFormScreen';
import { InventoryListScreen } from './screens/inventory/InventoryListScreen';
import { IngredientsScreen } from './screens/ingredients/IngredientsScreen';
import { RecipeDetailScreen } from './screens/recipes/RecipeDetailScreen';
import { RecipeFormScreen } from './screens/recipes/RecipeFormScreen';
import { RecipeImportScreen } from './screens/recipes/RecipeImportScreen';
import { RecommendScreen } from './screens/recommend/RecommendScreen';
import { ProfileScreen } from './screens/profile/ProfileScreen';
import { SessionProvider, useSession } from './hooks/useSession';
import {
  CONSUME_CONFIRM_PATTERN,
  INVENTORY_EDIT_PATTERN,
  RECIPE_DETAIL_PATTERN,
  ROUTES,
} from './routes';

/**
 * `staleTime: 0` + 读操作显式重试 是项目级默认（`design.md` §4.4）：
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
        retry: false,
        networkMode: 'always',
        refetchInterval: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: {
        // 变更绝不自动重试或在离线恢复后排队重放。
        retry: false,
        networkMode: 'always',
      },
    },
  });
}

const defaultQueryClient = createQueryClient();

/** 路径参数 → 屏幕 props 的唯一转接点；无 id 时回首页而不是白屏。 */
function RecipeDetailRoute() {
  const { id } = useParams();
  return id ? <RecipeDetailScreen recipeId={id} /> : <Navigate to={ROUTES.home} replace />;
}

function ConsumeConfirmRoute() {
  const { id } = useParams();
  return id ? <ConsumeConfirmScreen key={id} recipeId={id} /> : <Navigate to={ROUTES.home} replace />;
}

function InventoryEditRoute() {
  const { id } = useParams();
  return id ? (
    <InventoryFormScreen itemId={id} />
  ) : (
    <Navigate to={ROUTES.inventory} replace />
  );
}

function SessionNotice({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: { label: string; run: () => void };
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas px-5 text-center">
      <h1 className="text-[18px] font-semibold text-ink">{title}</h1>
      <p role={action ? 'alert' : 'status'} className="text-[14px] text-ink-muted">{detail}</p>
      {action ? (
        <button type="button" onClick={action.run} className="h-touch-lg rounded-control bg-brand px-5 text-ink-inverse">
          {action.label}
        </button>
      ) : null}
    </main>
  );
}

export function RequireSession({ children }: { children: ReactNode }) {
  const { status, error, retrySession, logout } = useSession();
  const location = useLocation();

  if (status === 'unknown') {
    return <SessionNotice title="正在检查登录状态…" detail="请稍候" />;
  }
  if (status === 'error') {
    return (
      <SessionNotice
        title="暂时无法确认登录状态"
        detail={error ?? '请检查网络后重试'}
        action={{ label: '重试', run: () => void retrySession() }}
      />
    );
  }
  if (status === 'loggingOut') {
    return <SessionNotice title="正在退出登录…" detail="此页面已锁定，正在确认服务端状态" />;
  }
  if (status === 'locallyLocked') {
    return (
      <SessionNotice
        title="本页已锁定"
        detail={error ?? '尚未确认服务端退出，请重试'}
        action={{ label: '重试退出', run: () => void logout() }}
      />
    );
  }
  if (status === 'anonymous') {
    return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}

export function AnonymousOnly({ children }: { children: ReactNode }) {
  const { status, error, logout } = useSession();
  if (status === 'authenticated') return <Navigate to={ROUTES.home} replace />;
  if (status === 'loggingOut') return <SessionNotice title="正在退出登录…" detail="请稍候" />;
  if (status === 'locallyLocked') {
    return (
      <SessionNotice
        title="本页已锁定"
        detail={error ?? '尚未确认服务端退出，请重试'}
        action={{ label: '重试退出', run: () => void logout() }}
      />
    );
  }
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
        path={ROUTES.recipeNew}
        element={
          <RequireSession>
            <RecipeFormScreen />
          </RequireSession>
        }
      />
      <Route
        path={ROUTES.recipeImport}
        element={
          <RequireSession>
            <RecipeImportScreen />
          </RequireSession>
        }
      />
      <Route
        path={ROUTES.inventory}
        element={
          <RequireSession>
            <InventoryListScreen />
          </RequireSession>
        }
      />
      <Route
        path={ROUTES.inventoryNew}
        element={
          <RequireSession>
            <InventoryFormScreen />
          </RequireSession>
        }
      />
      <Route
        path={INVENTORY_EDIT_PATTERN}
        element={
          <RequireSession>
            <InventoryEditRoute />
          </RequireSession>
        }
      />
      <Route
        path={ROUTES.ingredients}
        element={
          <RequireSession>
            <IngredientsScreen />
          </RequireSession>
        }
      />
      <Route
        path={RECIPE_DETAIL_PATTERN}
        element={
          <RequireSession>
            <RecipeDetailRoute />
          </RequireSession>
        }
      />
      <Route
        path={CONSUME_CONFIRM_PATTERN}
        element={
          <RequireSession>
            <ConsumeConfirmRoute />
          </RequireSession>
        }
      />
      <Route
        path={ROUTES.history}
        element={
          <RequireSession>
            <ConsumeHistoryScreen />
          </RequireSession>
        }
      />
      <Route
        path={ROUTES.profile}
        element={
          <RequireSession>
            <ProfileScreen />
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
