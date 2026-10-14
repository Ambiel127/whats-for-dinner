import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InventoryApi } from './api/client';

/**
 * 屏幕测试一律走 `api.mock`，不发任何网络请求。
 * 这里 mock 掉整个 `api` 模块，并按需替换库存列表的行为。
 */

const listMock = vi.fn<InventoryApi['list']>();

vi.mock('./api', async () => {
  const { createMockApi } = await import('./api/mock');
  const mock = createMockApi();
  return {
    api: {
      ...mock,
      inventory: { ...mock.inventory, list: listMock },
    },
    setUnauthorizedListener: () => {},
    errorMessage: (error: unknown) =>
      error instanceof Error ? error.message : '出错了，请稍后重试',
  };
});

const { createTestQueryClient, renderFullApp } = await import('./test-utils');
const { api } = await import('./api');

function renderAt(path: string) {
  return render(renderFullApp(createTestQueryClient(), path));
}

async function signIn(): Promise<void> {
  await api.auth.login({ username: 'admin', password: 'dev-password' });
}

beforeEach(async () => {
  listMock.mockReset();
  // mock 是模块级单例，测试之间必须重置会话，否则登录态会泄漏。
  await api.auth.logout();
});

describe('登录页', () => {
  it('登录后跳转到首页', async () => {
    const user = userEvent.setup();
    listMock.mockResolvedValue([]);
    renderAt('/login');

    await user.type(screen.getByLabelText('用户名'), 'admin');
    await user.type(screen.getByLabelText('密码'), 'dev-password');
    await user.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByRole('heading', { name: '今晚吃啥' })).toBeInTheDocument();
  });

  it('凭据错误时显示可行动的错误，且不清空已填内容', async () => {
    const user = userEvent.setup();
    renderAt('/login');

    await user.type(screen.getByLabelText('用户名'), 'admin');
    await user.type(screen.getByLabelText('密码'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: '登录' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('用户名或密码不正确');

    // 输入内容保留，用户只需要改密码，不需要重新填一遍。
    expect(screen.getByLabelText('用户名')).toHaveValue('admin');
    expect(screen.getByLabelText('密码')).toHaveValue('wrong-password');
  });

  it('登录按钮使用 ≥44px 的触控高度', () => {
    renderAt('/login');
    expect(screen.getByRole('button', { name: '登录' }).className).toContain('h-touch-lg');
  });
});

describe('首页四态', () => {
  it('会话未知时显示检查提示，而不是白屏', async () => {
    listMock.mockImplementation(() => new Promise(() => {}));
    renderAt('/');

    expect(await screen.findByText('正在检查登录状态…')).toBeInTheDocument();
  });

  it('空库存显示空态与下一步说明', async () => {
    await signIn();
    listMock.mockResolvedValue([]);
    renderAt('/');

    expect(await screen.findByText('还没有库存')).toBeInTheDocument();
  });

  it('有库存时列出条目，并标出无到期日的项', async () => {
    await signIn();
    listMock.mockResolvedValue([
      {
        id: 'i1',
        displayName: '番茄',
        ingredientId: null,
        quantity: 5,
        unit: '个',
        productionDate: null,
        expiryDate: '2026-10-16',
        createdAt: '2026-10-14T00:00:00.000Z',
        updatedAt: '2026-10-14T00:00:00.000Z',
      },
      {
        id: 'i2',
        displayName: '鸡蛋',
        ingredientId: null,
        quantity: 6,
        unit: '个',
        productionDate: null,
        expiryDate: null,
        createdAt: '2026-10-14T00:00:00.000Z',
        updatedAt: '2026-10-14T00:00:00.000Z',
      },
    ]);

    renderAt('/');

    expect(await screen.findByText('番茄')).toBeInTheDocument();
    expect(screen.getByText('6 个')).toBeInTheDocument();
    // 状态不能只靠颜色：无到期日必须有文字标签。
    expect(screen.getByText('无到期日')).toBeInTheDocument();
    expect(screen.getByText(/库存 2 件/)).toBeInTheDocument();
  });

  it('请求失败时显示错误与重试按钮，而不是白屏', async () => {
    const user = userEvent.setup();
    await signIn();
    listMock.mockRejectedValue(new Error('网络连接失败，请检查网络后重试'));
    renderAt('/');

    // 读操作会重试一次（指数退避约 1s），因此这里要等过重试窗口。
    expect(
      await screen.findByText('网络连接失败，请检查网络后重试', {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    listMock.mockResolvedValue([]);
    await user.click(screen.getByRole('button', { name: '重试' }));

    expect(await screen.findByText('还没有库存')).toBeInTheDocument();
  }, 15_000);
});

describe('受保护路由', () => {
  it('未登录访问首页会回到登录页', async () => {
    renderAt('/');

    expect(await screen.findByLabelText('用户名')).toBeInTheDocument();
  });
});
