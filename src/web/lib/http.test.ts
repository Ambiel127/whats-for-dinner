import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceSessionGeneration, ApiRequestError, notifyUnauthorized, setUnauthorizedListener } from './client';
import { httpApi } from './http';

afterEach(() => vi.unstubAllGlobals());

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

describe('live 模式下的做菜记录（M4 已接入）', () => {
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

  it('扣减确认 POST 到 /api/consumption，透传请求体，并解析事件', async () => {
    stubFetch({
      id: 'ev1',
      status: 'applied',
      recipeId: 'r1',
      recipeSource: 'manual',
      recipeTitle: '番茄炒蛋',
      items: [{ inventoryItemId: 'i1', quantity: 2, unit: '个' }],
      occurredAt: '2026-10-16T00:00:00.000Z',
      reversesEventId: null,
    });

    const input = {
      idempotencyKey: '49fd3911-6a5d-4d0c-8bb9-cb876b924121',
      recipeId: 'r1',
      recipeSource: 'manual',
      recipeTitle: '番茄炒蛋',
      items: [{ inventoryItemId: 'i1', quantity: 2, unit: '个' }],
    };
    const event = await httpApi.consumption.confirm(input);

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/consumption');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify(input),
    });
    expect(event.id).toBe('ev1');
    expect(event.status).toBe('applied');
  });

  it('撤销 POST 到 /api/consumption/:id/undo，路径参数转义', async () => {
    stubFetch({
      id: 'ev2',
      status: 'undone',
      recipeId: null,
      recipeSource: null,
      recipeTitle: null,
      items: [{ inventoryItemId: 'i1', quantity: 2, unit: '个' }],
      occurredAt: '2026-10-16T00:01:00.000Z',
      reversesEventId: 'ev1',
    });

    const event = await httpApi.consumption.undo('a b');

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/consumption/a%20b/undo');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' });
    expect(event.status).toBe('undone');
    expect(event.reversesEventId).toBe('ev1');
  });

  it('历史读取 /api/consumption/history，返回 events 数组', async () => {
    stubFetch({
      events: [
        {
          id: 'ev1',
          status: 'applied',
          recipeId: 'r1',
          recipeSource: 'manual',
          recipeTitle: '番茄炒蛋',
          items: [{ inventoryItemId: 'i1', quantity: 2, unit: '个' }],
          occurredAt: '2026-10-16T00:00:00.000Z',
          reversesEventId: null,
        },
      ],
    });

    const events = await httpApi.consumption.history();

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/consumption/history');
    expect(events).toHaveLength(1);
    expect(events[0]?.id).toBe('ev1');
  });
});

describe('HTTP cancellation', () => {
  it('passes the query AbortSignal to fetch and preserves an abort rejection', async () => {
    let observedSignal: AbortSignal | null = null;
    const abortingFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      observedSignal = init?.signal ?? null;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('The operation was aborted', 'AbortError')),
          { once: true },
        );
      });
    });
    vi.stubGlobal('fetch', abortingFetch);
    const controller = new AbortController();
    const request = httpApi.inventory.list(controller.signal);
    controller.abort();

    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(observedSignal).toBe(controller.signal);
  });
});

describe('live 模式下仍未实现的域', () => {
  it('OCR 明确报「尚未开放」，并保留手动录入路径', async () => {
    await expectNotImplemented(() => httpApi.ocr.recognize(new File([], 'x.jpg')), '手动填写');
  });
});

it('an HTTP 401 invalidates the current generation even with a non-JSON proxy body', async () => {
  const listener = vi.fn();
  setUnauthorizedListener(listener);
  const generation = advanceSessionGeneration();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>unauthorized</html>', { status: 401 })));
  try {
    await expect(httpApi.inventory.list()).rejects.toBeInstanceOf(ApiRequestError);
    expect(listener).toHaveBeenCalledExactlyOnceWith(generation);
    advanceSessionGeneration();
    notifyUnauthorized(generation);
    expect(listener).toHaveBeenCalledOnce();
  } finally {
    setUnauthorizedListener(null);
  }
});
