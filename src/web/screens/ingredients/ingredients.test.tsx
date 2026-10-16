import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M2 新屏幕（常用食材、库存编辑）的接线测试。
 * 一律走真实 `api.mock`（fixtures 种子数据），不发任何网络请求。
 * mock 是模块级单例：用例之间共享数据，顺序即前置条件。
 */
vi.mock('../../lib', async () => {
  const { createMockApi } = await import('../../lib/mock');
  const { ApiRequestError, errorMessage } = await import('../../lib/client');
  const mock = createMockApi();
  return {
    api: mock,
    setUnauthorizedListener: () => {},
    ApiRequestError,
    errorMessage,
  };
});

const { createTestQueryClient, renderFullApp } = await import('../../test-utils');
const { api } = await import('../../lib');

// 与 mock 的账密同源（见 `src/web/lib/mock.ts`），不依赖被 gitignore 的 `.env`。
const USERNAME = import.meta.env.VITE_MOCK_USERNAME ?? 'admin';
const PASSWORD = import.meta.env.VITE_MOCK_PASSWORD ?? 'dev-password';

function renderAt(path: string) {
  return render(renderFullApp(createTestQueryClient(), path));
}

async function signIn(): Promise<void> {
  await api.auth.login({ username: USERNAME, password: PASSWORD });
}

beforeEach(async () => {
  await api.auth.logout();
});

describe('常用食材页', () => {
  it('未登录访问会回到登录页', async () => {
    renderAt('/ingredients');
    expect(await screen.findByLabelText('用户名')).toBeInTheDocument();
  });

  it('展示种子食材，可新增一条', async () => {
    const user = userEvent.setup();
    await signIn();
    renderAt('/ingredients');

    expect(await screen.findByText('西兰花')).toBeInTheDocument();

    await user.type(screen.getByLabelText('新食材名称'), '菠菜');
    await user.type(screen.getByLabelText('新食材默认单位'), '把');
    await user.click(screen.getByRole('button', { name: '添加' }));

    expect(await screen.findByText('菠菜')).toBeInTheDocument();
  });

  it('重名食材展示后端返回的可读提示', async () => {
    const user = userEvent.setup();
    await signIn();
    renderAt('/ingredients');
    await screen.findByText('西兰花');

    await user.type(screen.getByLabelText('新食材名称'), '西兰花');
    await user.type(screen.getByLabelText('新食材默认单位'), '颗');
    await user.click(screen.getByRole('button', { name: '添加' }));

    // 断言后端返回的原文案（mock 与后端同一句），而不是前端自编的兑底文案。
    expect(await screen.findByRole('alert')).toHaveTextContent('「西兰花」已经在常用食材里了');
  });
});

describe('库存编辑', () => {
  it('列表项可点进编辑，预填当前值并保存新数量', async () => {
    const user = userEvent.setup();
    await signIn();
    renderAt('/inventory');

    await user.click(await screen.findByRole('button', { name: '编辑 大蒜' }));

    const quantity = await screen.findByLabelText('数量（近似）');
    expect(quantity).toHaveValue(3);

    await user.clear(quantity);
    await user.type(quantity, '42');
    await user.click(screen.getByRole('button', { name: '保存' }));

    // 回到列表，数量已更新。
    expect(await screen.findByText(/42 头/)).toBeInTheDocument();
  });
});
