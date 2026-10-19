import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from './client';
import { httpApi } from './http';

/**
 * M2 到 M3/M4 之间，live 模式下的应用部分域尚未实现。M2 `prd.md` 要求未实现的
 * 域「继续返回文档化的空态，不用假数据冒充」，所以这里钉住两类行为：
 *
 * - **读路径**返回空态，屏幕显示「还没有……」而不是报错。
 * - **写路径**明确抛 `not_implemented`，绝不假装成功。
 *
 * 这些断言不联网：真实请求一旦恢复，测试会立刻失败，提醒同步更新。
 * M4/M5 落地时删除对应断言即可。
 */

async function expectNotImplemented(action: () => Promise<unknown>, keyword: string) {
  await expect(action()).rejects.toBeInstanceOf(ApiRequestError);
  await action().catch((error: unknown) => {
    const apiError = error as ApiRequestError;
    expect(apiError.code).toBe('not_implemented');
    expect(apiError.status).toBe(501);
    // 文案必须可行动，且是 zh-CN（error-handling.md）。
    expect(apiError.message).toContain(keyword);
  });
}

describe('live 模式下的菜谱请求（M3 已接入）', () => {
  const fetchMock = vi.fn();

  function stubFetch(payload: unknown, status = 200): void {
    fetchMock.mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      text: async () => JSON.stringify(payload),
    });
  }

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('推荐把 ingredientIds 编码成重复查询参数，空数组时一个都不带', async () => {
    stubFetch({ results: [], partial: false });
    await httpApi.recipe.recommend({ mode: 'manual', ingredientIds: ['a', 'b'] });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      '/api/recommend?mode=manual&ingredientIds=a&ingredientIds=b',
    );

    fetchMock.mockClear();
    stubFetch({ results: [], partial: false });
    await httpApi.recipe.recommend({ mode: 'expiring', ingredientIds: [] });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/recommend?mode=expiring');
  });

  it('菜谱详情转义路径参数，并接受 url 为 null（手动新增无外部链接）', async () => {
    stubFetch({
      id: 'r1',
      source: {
        provider: 'manual',
        sourceId: 'r1',
        title: '番茄炒蛋',
        url: null,
        attributionText: '自建菜谱',
        license: 'self-authored',
      },
      imageUrl: null,
      ingredients: [],
      steps: [],
    });

    const recipe = await httpApi.recipe.get('a b');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/recipes/a%20b');
    expect(recipe.source.url).toBeNull();
  });

  it('JSON 导入 POST 到 /api/recipes/import，并回传逐条失败原因', async () => {
    stubFetch({ imported: 1, failures: [{ index: 1, reason: '授权标识无法确认' }] });

    const result = await httpApi.recipe.import({ title: 'x' } as never);

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/recipes/import');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' });
    expect(result.failures).toEqual([{ index: 1, reason: '授权标识无法确认' }]);
  });
});

describe('live 模式下未实现的域', () => {
  it('做菜记录返回空列表，而不是 404', async () => {
    await expect(httpApi.consumption.history()).resolves.toEqual([]);
  });

  it('扣减确认明确报「尚未开放」，绝不假装成功', async () => {
    await expectNotImplemented(
      () =>
        httpApi.consumption.confirm({
          recipeId: 'r1',
          recipeSource: null,
          recipeTitle: null,
          items: [],
        }),
      '扣减',
    );
  });

  it('撤销明确报「尚未开放」', async () => {
    await expectNotImplemented(() => httpApi.consumption.undo('e1'), '撤销');
  });

  it('OCR 明确报「尚未开放」，并保留手动录入路径', async () => {
    await expectNotImplemented(() => httpApi.ocr.recognize(new File([], 'x.jpg')), '手动填写');
  });
});
