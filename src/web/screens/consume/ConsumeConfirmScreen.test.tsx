import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as LibModule from '../../lib';
import { createMockApi } from '../../lib/mock';

vi.mock('../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof LibModule>();
  const { createMockApi } = await import('../../lib/mock');
  return { ...actual, api: createMockApi(), setUnauthorizedListener: () => {} };
});

const { api, ApiRequestError } = await import('../../lib');
const { createTestQueryClient, renderFullApp } = await import('../../test-utils');
let fresh: ReturnType<typeof createMockApi>;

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
