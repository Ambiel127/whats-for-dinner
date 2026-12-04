import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as LibModule from '../../lib';
import { createMockApi } from '../../lib/mock';

vi.mock('../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof LibModule>();
  const { createMockApi } = await import('../../lib/mock');
  return { ...actual, api: createMockApi(), setUnauthorizedListener: () => {} };
});

const { api, ApiRequestError } = await import('../../lib');
const { createTestQueryClient, renderFullApp, TestProviders } = await import('../../test-utils');
const { AppRoutes } = await import('../../App');
let fresh: ReturnType<typeof createMockApi>;

function SwitchRecipeAction() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => void navigate('/recipes/recipe-tomato-egg/consume')}>切换菜谱</button>;
}

beforeEach(async () => {
  fresh = createMockApi();
  await fresh.auth.login({
    username: import.meta.env.VITE_MOCK_USERNAME ?? 'admin',
    password: import.meta.env.VITE_MOCK_PASSWORD ?? 'dev-password',
  });
  vi.spyOn(api.auth, 'session').mockImplementation(fresh.auth.session);
  vi.spyOn(api.inventory, 'list').mockImplementation(fresh.inventory.list);
  vi.spyOn(api.recipe, 'get').mockImplementation(fresh.recipe.get);
  vi.spyOn(api.recipe, 'recommend').mockImplementation(fresh.recipe.recommend);
  vi.spyOn(api.consumption, 'confirm').mockImplementation(fresh.consumption.confirm);
});

afterEach(() => vi.restoreAllMocks());

describe('确认意图键', () => {
  it('失败后手动重试和重渲染复用 UUID；重新进入确认生成新键', async () => {
    const user = userEvent.setup();
    const keyA = '49fd3911-6a5d-4d0c-8bb9-cb876b924121';
    const keyB = 'bc401ddd-cb9b-45fc-916d-2c9e5688c20e';
    const uuid = vi.spyOn(crypto, 'randomUUID').mockReturnValueOnce(keyA).mockReturnValueOnce(keyB);
    let failResponse: () => void = () => {};
    const responseLost = new Promise<void>((resolve) => { failResponse = resolve; });
    const confirm = vi.spyOn(api.consumption, 'confirm').mockImplementationOnce(async (input) => {
      // 服务端已提交，但客户端没有收到响应；重试必须重放而不是再次扣减。
      await fresh.consumption.confirm(input);
      await responseLost;
      throw new ApiRequestError('network_error', '网络连接失败，请检查网络后重试', 0);
    });
    const baseline = await fresh.consumption.history();
    const client = createTestQueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render(renderFullApp(client, '/recipes/recipe-pepper-potato/consume'));

    expect(await screen.findByLabelText('土豆 数量')).toHaveValue(2);
    expect(uuid).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: '确认扣减' }));
    expect(await screen.findByRole('button', { name: '正在扣减…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '取消，不扣了' })).toBeDisabled();
    failResponse();
    expect(await screen.findByRole('alert')).toHaveTextContent('点「确认扣减」可重试');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(uuid).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '确认扣减' }));
    await user.click(await screen.findByRole('button', { name: '返回菜谱' }));
    expect(await screen.findByText('土豆去皮切丝，清水浸泡去淀粉。')).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm.mock.calls[0]?.[0].idempotencyKey).toBe(keyA);
    expect(confirm.mock.calls[1]?.[0]).toEqual(confirm.mock.calls[0]?.[0]);
    expect(await fresh.consumption.history()).toHaveLength(baseline.length + 1);
    expect((await fresh.inventory.list()).find((item) => item.id === 'inv-potato')?.quantity).toBe(2);
    for (const key of ['inventory', 'consumption', 'recommendations']) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
    }

    await user.click(screen.getByRole('button', { name: '做这道菜' }));
    expect(await screen.findByLabelText('土豆 数量')).toHaveValue(2);
    expect(uuid).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole('button', { name: '确认扣减' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(3));
    expect(confirm.mock.calls[2]?.[0].idempotencyKey).toBe(keyB);
    await user.click(await screen.findByRole('button', { name: '返回菜谱' }));
    expect(await screen.findByText('土豆去皮切丝，清水浸泡去淀粉。')).toBeInTheDocument();
    expect(await fresh.consumption.history()).toHaveLength(baseline.length + 2);
  });

  it('409 冲突保留重新进入页面的指引，不追加原地重试提示', async () => {
    const user = userEvent.setup();
    vi.spyOn(api.consumption, 'confirm').mockRejectedValue(
      new ApiRequestError('conflict', '这次确认的信息已变化，请重新进入扣减确认页', 409),
    );
    render(renderFullApp(createTestQueryClient(), '/recipes/recipe-pepper-potato/consume'));
    await user.click(await screen.findByRole('button', { name: '确认扣减' }));
    const error = await screen.findByRole('alert');
    expect(error).toHaveTextContent('请重新进入扣减确认页');
    expect(error).not.toHaveTextContent('点「确认扣减」可重试');
  });

  it('响应丢失后编辑数量触发真实 409，退出重进以新意图恢复', async () => {
    const user = userEvent.setup();
    const uuid = vi.spyOn(crypto, 'randomUUID');
    const confirm = vi.spyOn(api.consumption, 'confirm').mockImplementationOnce(async (input) => {
      await fresh.consumption.confirm(input);
      throw new ApiRequestError('network_error', '网络连接失败，请检查网络后重试', 0);
    });
    const baseline = await fresh.consumption.history();
    render(renderFullApp(createTestQueryClient(), '/recipes/recipe-pepper-potato/consume'));

    await user.click(await screen.findByRole('button', { name: '确认扣减' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('点「确认扣减」可重试');
    await user.click(screen.getByRole('button', { name: '减少 土豆 数量' }));
    expect(screen.getByLabelText('土豆 数量')).toHaveValue(1);
    await user.click(screen.getByRole('button', { name: '确认扣减' }));
    const conflict = await screen.findByRole('alert');
    expect(conflict).toHaveTextContent('请重新进入扣减确认页');
    expect(conflict).not.toHaveTextContent('点「确认扣减」可重试');
    expect(confirm.mock.calls[1]?.[0].idempotencyKey).toBe(confirm.mock.calls[0]?.[0].idempotencyKey);
    expect(await fresh.consumption.history()).toHaveLength(baseline.length + 1);
    expect((await fresh.inventory.list()).find((item) => item.id === 'inv-potato')?.quantity).toBe(2);

    await user.click(screen.getByRole('button', { name: '取消，不扣了' }));
    await user.click(await screen.findByRole('button', { name: '做这道菜' }));
    expect(await screen.findByLabelText('土豆 数量')).toHaveValue(2);
    await user.click(screen.getByRole('button', { name: '减少 土豆 数量' }));
    await user.click(screen.getByRole('button', { name: '确认扣减' }));
    await user.click(await screen.findByRole('button', { name: '返回菜谱' }));
    expect(await screen.findByText('土豆去皮切丝，清水浸泡去淀粉。')).toBeInTheDocument();
    expect(uuid).toHaveBeenCalledTimes(2);
    expect(confirm.mock.calls[2]?.[0].idempotencyKey).not.toBe(confirm.mock.calls[0]?.[0].idempotencyKey);
    expect(await fresh.consumption.history()).toHaveLength(baseline.length + 2);
    expect((await fresh.inventory.list()).find((item) => item.id === 'inv-potato')?.quantity).toBe(1);
  });

  it('取消后重新进入确认也生成新键', async () => {
    const user = userEvent.setup();
    const uuid = vi.spyOn(crypto, 'randomUUID');
    render(renderFullApp(createTestQueryClient(), '/recipes/recipe-pepper-potato/consume'));
    await user.click(await screen.findByRole('button', { name: '取消，不扣了' }));
    await user.click(await screen.findByRole('button', { name: '做这道菜' }));
    expect(await screen.findByLabelText('土豆 数量')).toHaveValue(2);
    expect(uuid).toHaveBeenCalledTimes(2);
    expect(uuid.mock.results[0]?.value).not.toBe(uuid.mock.results[1]?.value);
  });
});


describe('确认页实时库存与输入契约', () => {
  it('动态路由切换菜谱时重置库存草稿与确认意图', async () => {
    const user = userEvent.setup();
    render(
      <TestProviders client={createTestQueryClient()} initialPath="/recipes/recipe-pepper-potato/consume">
        <><AppRoutes /><SwitchRecipeAction /></>
      </TestProviders>,
    );
    expect(await screen.findByLabelText('土豆 数量')).toHaveValue(2);
    await user.click(screen.getByRole('button', { name: '切换菜谱' }));
    expect(await screen.findByLabelText('番茄 数量')).toHaveValue(2);
    expect(screen.queryByLabelText('土豆 数量')).not.toBeInTheDocument();
  });
  it('清空跳过，负数/超限明确阻止；显示数量与请求一致', async () => {
    const user = userEvent.setup();
    const pepper = await fresh.inventory.create({ displayName: '青椒', ingredientId: 'ing-green-pepper', quantity: 1, unit: '个', expiryDate: null });
    const confirm = vi.spyOn(api.consumption, 'confirm');
    render(renderFullApp(createTestQueryClient(), '/recipes/recipe-pepper-potato/consume'));
    const potato = await screen.findByLabelText('土豆 数量');
    for (const value of ['99', '-1']) {
      fireEvent.change(potato, { target: { value } });
      expect(potato).toHaveValue(Number(value));
      expect(potato).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByRole('button', { name: '确认扣减' })).toBeDisabled();
      expect(screen.getByRole('alert')).toBeInTheDocument();
    }
    fireEvent.change(potato, { target: { value: '' } });
    expect(potato).toHaveValue(null);
    fireEvent.change(screen.getByLabelText('青椒 数量'), { target: { value: '0.5' } });
    await user.click(screen.getByRole('button', { name: '确认扣减' }));
    await screen.findByText('已记录实际扣减');
    expect(confirm.mock.calls[0]?.[0].items).toEqual([{ inventoryItemId: pepper.id, quantity: 0.5, unit: '个' }]);
  });

  it('单位确认后刷新不让旧的扣减分配覆盖用户草稿', async () => {
    const user = userEvent.setup();
    render(renderFullApp(createTestQueryClient(), '/recipes/recipe-pepper-potato/consume'));
    await screen.findByLabelText('土豆 数量');
    fireEvent.change(screen.getByLabelText('土豆 数量'), { target: { value: '0.5' } });
    await fresh.inventory.update('inv-potato', { quantity: 3, unit: '盒' });
    await user.click(screen.getByRole('button', { name: '刷新库存' }));
    await screen.findByText(/库存 3 盒/);
    await user.click(screen.getByRole('button', { name: '按当前单位核对（清空原数量）' }));
    fireEvent.change(screen.getByLabelText('土豆 数量'), { target: { value: '1' } });
    await user.click(screen.getByRole('button', { name: '刷新库存' }));
    await screen.findByText(/库存 3 盒/);
    expect(screen.getByLabelText('土豆 数量')).toHaveValue(1);
    expect(screen.getByRole('button', { name: '确认扣减' })).toBeEnabled();
  });

  it('等待本次库存读取初始化，而非缓存预填；刷新保留数量但更新单位和现量', async () => {
    const user = userEvent.setup();
    const stale = await fresh.inventory.list();
    const client = createTestQueryClient();
    client.setQueryData(['inventory'], stale);
    await fresh.inventory.update('inv-potato', { quantity: 1 });
    render(renderFullApp(client, '/recipes/recipe-pepper-potato/consume'));
    expect(await screen.findByLabelText('土豆 数量')).toHaveValue(1);
    fireEvent.change(screen.getByLabelText('土豆 数量'), { target: { value: '0.5' } });
    await fresh.inventory.update('inv-potato', { quantity: 3, unit: '盒' });
    await user.click(screen.getByRole('button', { name: '刷新库存' }));
    await screen.findByText(/库存 3 盒/);
    expect(screen.getByLabelText('土豆 数量')).toHaveValue(0.5);
    expect(screen.getByRole('button', { name: '确认扣减' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '按当前单位核对（清空原数量）' }));
    expect(screen.getByLabelText('土豆 数量')).toHaveValue(null);
    const row = screen.getByLabelText('土豆 数量').closest('li');
    if (!row) throw new Error('missing row');
    const { within } = await import('@testing-library/react');
    await user.click(within(row).getByRole('button', { name: '用完' }));
    expect(screen.getByLabelText('土豆 数量')).toHaveValue(3);
    expect(screen.getByRole('button', { name: '确认扣减' })).toBeEnabled();
  });

  it('并发少扣/零行反馈实际量，不自动离开结果页', async () => {
    const user = userEvent.setup();
    await fresh.inventory.create({ displayName: '青椒', ingredientId: 'ing-green-pepper', quantity: 2, unit: '个', expiryDate: null });
    vi.spyOn(api.consumption, 'confirm').mockImplementation(async (input) => {
      await fresh.inventory.update('inv-potato', { quantity: 1 });
      const pepper = (await fresh.inventory.list()).find((item) => item.ingredientId === 'ing-green-pepper');
      if (pepper) await fresh.inventory.update(pepper.id, { quantity: 1 });
      return fresh.consumption.confirm(input);
    });
    render(renderFullApp(createTestQueryClient(), '/recipes/recipe-pepper-potato/consume'));
    await user.click(await screen.findByRole('button', { name: '确认扣减' }));
    expect(await screen.findByText(/土豆：请求 2 个，实际扣减 1 个/)).toHaveTextContent('少扣或未扣');
    expect(screen.getByText(/青椒：请求 2 个，实际扣减 1 个/)).toHaveTextContent('少扣或未扣');
    expect(screen.getByRole('heading', { name: '扣减结果' })).toBeInTheDocument();
  });

  it('离页后的成功只刷新缓存，不抢导航或展示旧结果', async () => {
    const user = userEvent.setup();
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(api.consumption, 'confirm').mockImplementation(async (input) => { await gate; return fresh.consumption.confirm(input); });
    const client = createTestQueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render(renderFullApp(client, '/recipes/recipe-pepper-potato/consume'));
    await user.click(await screen.findByRole('button', { name: '确认扣减' }));
    await user.click(screen.getByRole('link', { name: /库存/ }));
    await screen.findByRole('heading', { name: '我的库存' });
    release();
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['consumption'] }));
    expect(screen.getByRole('heading', { name: '我的库存' })).toBeInTheDocument();
    expect(screen.queryByText('已记录实际扣减')).not.toBeInTheDocument();
  });
});
