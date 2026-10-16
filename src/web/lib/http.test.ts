import { describe, expect, it } from 'vitest';
import { ApiRequestError } from './client';
import { httpApi } from './http';

/**
 * M2 到 M3/M4 之间，live 模式下的应用只有库存。M2 `prd.md` 要求未实现的域
 * 「继续返回文档化的空态，不用假数据冒充」，所以这里钉住两类行为：
 *
 * - **读路径**返回空态，屏幕显示「还没有……」而不是报错。
 * - **写路径**明确抛 `not_implemented`，绝不假装成功。
 *
 * 这些断言不联网：真实请求一旦恢复，测试会立刻失败，提醒同步更新。
 * M3/M4 落地时删除对应断言即可。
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

describe('live 模式下未实现的域', () => {
  it('推荐返回文档化空态，而不是 404', async () => {
    const result = await httpApi.recipe.recommend({ mode: 'expiring', ingredientIds: [] });
    expect(result).toEqual({ results: [], partial: false });
  });

  it('做菜记录返回空列表，而不是 404', async () => {
    await expect(httpApi.consumption.history()).resolves.toEqual([]);
  });

  it('菜谱详情明确报「尚未开放」', async () => {
    await expectNotImplemented(() => httpApi.recipe.get('any-id'), '菜谱');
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
