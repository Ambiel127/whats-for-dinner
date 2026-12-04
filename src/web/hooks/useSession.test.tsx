import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from './useSession';
import { api } from '../lib';
import type { SessionResponse } from '../../shared/types';

vi.mock('../lib', () => ({
  api: {
    auth: {
      login: vi.fn(),
      logout: vi.fn(),
      session: vi.fn(),
    },
  },
  setUnauthorizedListener: vi.fn(),
}));

const mockedApi = vi.mocked(api, true);

/**
 * 回归测试（logout 不跳登录页 bug）：
 * logout 后 session 查询必须变为 anonymous 并驱动路由跳转。
 * 根因是 queryClient.clear() 移除了仍挂载的 session 查询，
 * invalidateQueries 找不到它，观察者持有旧数据。
 */
describe('useSession logout', () => {
  let queryClient: QueryClient;

  const authenticated: SessionResponse = {
    status: 'authenticated',
    username: 'admin',
    expiresAt: '2099-01-01T00:00:00.000Z',
  };
  const anonymous: SessionResponse = {
    status: 'anonymous',
    username: null,
    expiresAt: null,
  };

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mockedApi.auth.session.mockResolvedValue(authenticated);
    mockedApi.auth.logout.mockImplementation(async () => {
      return anonymous;
    });
  });

  afterEach(() => {
    queryClient.clear();
    onlineManager.setOnline(true);
    focusManager.setFocused(undefined);
    vi.clearAllMocks();
  });

  function Probe() {
    const { status, error, logout, retrySession } = useSession();
    return (
      <div>
        <span data-testid="status">{status}</span>
        {error ? <span role="alert">{error}</span> : null}
        <button type="button" onClick={() => void logout()}>
          退出
        </button>
        <button type="button" onClick={() => void retrySession()}>
          重试检查
        </button>
      </div>
    );
  }

  it('logout 后状态翻转为 anonymous 并清理业务缓存，但保留 session observer', async () => {
    queryClient.setQueryData(['inventory'], [{ id: 'private-item' }]);
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SessionProvider>
            <Probe />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    await userEvent.click(screen.getByRole('button', { name: '退出' }));

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
    expect(queryClient.getQueryData(['inventory'])).toBeUndefined();
    expect(queryClient.getQueryCache().find({ queryKey: ['session'] })).toBeDefined();
  });

  it('focus 和 reconnect 不会自动重查或续期 session', async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SessionProvider>
            <Probe />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    mockedApi.auth.session.mockClear();

    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockedApi.auth.session).not.toHaveBeenCalled();
    focusManager.setFocused(undefined);
  });

  it('初次 session 查询失败后显示错误，并允许用户显式重试', async () => {
    mockedApi.auth.session
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(anonymous);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SessionProvider>
            <Probe />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('error'));
    expect(screen.getByRole('alert')).toHaveTextContent('无法检查登录状态');
    await userEvent.click(screen.getByRole('button', { name: '重试检查' }));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
  });

  it('退出失败时锁定当前页并诚实提示，显式重试成功后才变为 anonymous', async () => {
    mockedApi.auth.logout
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(anonymous);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SessionProvider>
            <Probe />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    await userEvent.click(screen.getByRole('button', { name: '退出' }));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('locallyLocked'));
    expect(screen.getByRole('alert')).toHaveTextContent('尚未确认服务端退出');

    await userEvent.click(screen.getByRole('button', { name: '退出' }));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
  });
});
