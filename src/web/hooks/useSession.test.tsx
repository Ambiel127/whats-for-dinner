import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
    vi.clearAllMocks();
  });

  function Probe() {
    const { status, logout } = useSession();
    return (
      <div>
        <span data-testid="status">{status}</span>
        <button type="button" onClick={() => void logout()}>
          退出
        </button>
      </div>
    );
  }

  it('logout 后状态翻转为 anonymous', async () => {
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
  });
});
