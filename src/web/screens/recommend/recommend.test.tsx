import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as LibModule from '../../lib';

/**
 * 推荐页两个入口的接线测试（`design.md` §6.2、§7）。
 * 默认走真实 `api.mock`（fixtures 种子数据）；需要控制结果集的用例
 * 才用 `vi.spyOn` 替换 `recommend`。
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
  vi.restoreAllMocks();
});

describe('推荐页 · 选主食材', () => {
  it('未选食材时给引导空态，且不发推荐请求', async () => {
    const user = userEvent.setup();
    await signIn();
    const recommendSpy = vi.spyOn(api.recipe, 'recommend');
    renderAt('/recommend');

    await user.click(await screen.findByRole('tab', { name: '选主食材' }));

    expect(await screen.findByText('先选几样主食材')).toBeInTheDocument();
    // 初始落在临期入口会发一次请求；切到手动且未选食材后不得再发。
    expect(
      recommendSpy.mock.calls.filter(([input]) => input.mode === 'manual'),
    ).toHaveLength(0);
  });

  it('选中主食材后展示卡片，未选中的食材标为缺少', async () => {
    const user = userEvent.setup();
    await signIn();
    renderAt('/recommend');

    await user.click(await screen.findByRole('tab', { name: '选主食材' }));
    await user.click(await screen.findByRole('button', { name: '番茄' }));

    // 含番茄的菜谱成为完整匹配，卡片可见。
    expect(await screen.findByRole('button', { name: /番茄炒蛋/ })).toBeInTheDocument();
    // 不含番茄的菜谱退为部分匹配，且必须点名缺什么（不能只给个数量）。
    const broccoli = await screen.findByRole('button', { name: /蒜蓉西兰花/ });
    expect(within(broccoli).getByText('还缺：番茄')).toBeInTheDocument();
  });

  it('清空选择后回到引导空态', async () => {
    const user = userEvent.setup();
    await signIn();
    renderAt('/recommend');

    await user.click(await screen.findByRole('tab', { name: '选主食材' }));
    await user.click(await screen.findByRole('button', { name: '番茄' }));
    await screen.findByRole('button', { name: /番茄炒蛋/ });

    await user.click(screen.getByRole('button', { name: '清空选择' }));

    expect(await screen.findByText('先选几样主食材')).toBeInTheDocument();
  });
});

describe('推荐页 · 按临期推荐', () => {
  it('默认入口就是临期推荐，完整匹配排在部分匹配之前', async () => {
    await signIn();
    renderAt('/recommend');

    const garlicBroccoli = await screen.findByRole('button', { name: /蒜蓉西兰花/ });
    const tomatoNoodle = await screen.findByRole('button', { name: /番茄鸡蛋面/ });

    // DOM 顺序即展示顺序：完整匹配在前。
    expect(
      garlicBroccoli.compareDocumentPosition(tomatoNoodle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // 部分匹配有明确文字标注。
    expect(screen.getByText('面条 缺')).toBeInTheDocument();
  });

  it('结果为空时走 empty 态并给下一步，而不是白屏', async () => {
    await signIn();
    vi.spyOn(api.recipe, 'recommend').mockResolvedValue({ results: [], partial: false });
    renderAt('/recommend');

    expect(await screen.findByText('没有匹配的菜谱')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '去看库存' })).toBeInTheDocument();
  });

  it('推荐失败时显示错误与重试，而不是白屏', async () => {
    await signIn();
    vi.spyOn(api.recipe, 'recommend').mockRejectedValue(new Error('后端开小差了'));
    renderAt('/recommend');

    // `useRecommendations` 显式 `retry: 1`，退避重试后才落到错误态。
    expect(await screen.findByText('后端开小差了', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  });

  it('到期日只用于排序的说明始终可见', async () => {
    await signIn();
    renderAt('/recommend');

    expect(
      await screen.findByText(/到期日只用于排序，不代表食品安全判断/),
    ).toBeInTheDocument();
  });
});
