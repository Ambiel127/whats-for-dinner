import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as LibModule from '../../lib';

/**
 * M3 菜谱录入（手动新增 + JSON 导入）的接线测试。
 * 一律走真实 `api.mock`（fixtures 种子数据），不发任何网络请求。
 * mock 是模块级单例：用例之间共享数据，顺序即前置条件。
 */
vi.mock('../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof LibModule>();
  const { createMockApi } = await import('../../lib/mock');
  return { ...actual, api: createMockApi(), setUnauthorizedListener: () => {} };
});

const { createTestQueryClient, renderFullApp } = await import('../../test-utils');
const { api } = await import('../../lib');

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

describe('手动新增菜谱', () => {
  it('填完保存后进入详情页，步骤按顺序展示', async () => {
    const user = userEvent.setup();
    await signIn();
    renderAt('/recipes/new');

    await user.type(await screen.findByLabelText('菜名'), '手撕包菜');
    await user.type(screen.getByLabelText('原料'), '包菜 1 颗{enter}干辣椒 3 个');
    await user.type(screen.getByLabelText('步骤'), '包菜手撕成块{enter}热锅爆香干辣椒{enter}下包菜大火翻炒');

    // 解析结果实时可见，用户不用猜格式对不对。
    expect(screen.getByText(/已识别 2 样原料：包菜、干辣椒/)).toBeInTheDocument();
    expect(screen.getByText('共 3 步。')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '保存菜谱' }));

    expect(await screen.findByText('包菜手撕成块')).toBeInTheDocument();
    expect(screen.getByText('热锅爆香干辣椒')).toBeInTheDocument();
    expect(screen.getByText('下包菜大火翻炒')).toBeInTheDocument();
  });

  it('菜名为空时给出可读错误，不发出请求', async () => {
    const user = userEvent.setup();
    await signIn();
    const createSpy = vi.spyOn(api.recipe, 'create');
    renderAt('/recipes/new');

    await user.click(await screen.findByRole('button', { name: '保存菜谱' }));

    expect(await screen.findByText('菜谱标题不能为空')).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();
    createSpy.mockRestore();
  });
});

describe('JSON 导入菜谱', () => {
  it('非法 JSON 给出可读错误，而不是静默失败', async () => {
    const user = userEvent.setup();
    await signIn();
    const importSpy = vi.spyOn(api.recipe, 'import');
    renderAt('/recipes/import');

    // 粘贴 JSON 用 `fireEvent.change`：`user.type` 会把 `{` 当成按键描述符。
    fireEvent.change(await screen.findByLabelText('JSON 内容'), {
      target: { value: '{{ 不是 JSON' },
    });
    await user.click(screen.getByRole('button', { name: '开始导入' }));

    expect(await screen.findByText(/不是合法的 JSON/)).toBeInTheDocument();
    expect(importSpy).not.toHaveBeenCalled();
    importSpy.mockRestore();
  });

  it('合法单条导入成功，并给出可行动的去向', async () => {
    const user = userEvent.setup();
    await signIn();
    renderAt('/recipes/import');

    fireEvent.change(await screen.findByLabelText('JSON 内容'), {
      target: {
        value: JSON.stringify({
          title: '导入的菜',
          provider: 'manual',
          attributionText: '自建菜谱',
          license: 'self-authored',
          ingredients: [{ name: '土豆', sourceQuantity: 2, sourceUnit: '个' }],
          steps: ['洗净', '切丝'],
        }),
      },
    });
    await user.click(screen.getByRole('button', { name: '开始导入' }));

    expect(await screen.findByText('成功导入 1 条')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '去看推荐' })).toBeInTheDocument();
  });

  it('授权标识未知的条目被拒绝，其余照常导入并列出原因', async () => {
    const user = userEvent.setup();
    await signIn();
    renderAt('/recipes/import');

    fireEvent.change(await screen.findByLabelText('JSON 内容'), {
      target: {
        value: JSON.stringify([
          {
            title: '来源不明',
            provider: 'unknown',
            attributionText: '未知来源',
            license: 'all-rights-reserved',
          },
          {
            title: '可以导入',
            provider: 'manual',
            attributionText: '自建菜谱',
            license: 'self-authored',
          },
        ]),
      },
    });
    await user.click(screen.getByRole('button', { name: '开始导入' }));

    expect(await screen.findByText('成功导入 1 条')).toBeInTheDocument();
    expect(screen.getByText('1 条未导入：')).toBeInTheDocument();
    expect(screen.getByText(/第 1 条：授权标识「all-rights-reserved」无法确认/)).toBeInTheDocument();
  });
});
