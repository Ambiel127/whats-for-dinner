import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Recommendation } from '../../../shared/types';
import type * as LibModule from '../../lib';

vi.mock('../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof LibModule>();
  const { createMockApi } = await import('../../lib/mock');
  return { ...actual, api: createMockApi(), setUnauthorizedListener: () => {} };
});

const { api } = await import('../../lib');
const { createTestQueryClient, renderFullApp } = await import('../../test-utils');

beforeEach(() => {
  vi.spyOn(api.auth, 'session').mockResolvedValue({
    status: 'authenticated',
    username: 'tester',
    expiresAt: '2099-01-01T00:00:00.000Z',
  });
  vi.spyOn(api.ingredients, 'list').mockResolvedValue([
    { id: 'tomato', name: '番茄', defaultUnit: '个' },
    { id: 'egg', name: '鸡蛋', defaultUnit: '个' },
  ]);
  vi.spyOn(api.inventory, 'list').mockResolvedValue([]);
  vi.spyOn(api.recipe, 'recommend').mockResolvedValue({ results: [], partial: false });
});

afterEach(() => vi.restoreAllMocks());

function recommendation(
  id: string,
  title: string,
  matchKind: Recommendation['matchKind'],
): Recommendation {
  const missingId = matchKind === 'full' ? 'egg' : 'cheese';
  const missingName = matchKind === 'full' ? '鸡蛋' : '奶酪';
  return {
    recipe: {
      id,
      source: {
        provider: 'manual',
        sourceId: id,
        title,
        url: null,
        attributionText: '测试菜谱',
        license: 'CC0',
      },
      imageUrl: null,
      ingredients: [
        { rawText: '番茄 1 个', ingredientId: 'tomato', sourceQuantity: 1, sourceUnit: '个' },
        { rawText: missingName, ingredientId: missingId, sourceQuantity: null, sourceUnit: null },
      ],
      steps: [{ index: 1, text: '将食材放入锅中煮熟。' }],
    },
    matchKind,
    matches: [
      {
        ingredientId: 'tomato',
        name: '番茄',
        inventoryItemIds: ['stock-tomato'],
        hasStock: true,
        expiringInDays: 2,
        isExpired: false,
      },
      {
        ingredientId: missingId,
        name: missingName,
        inventoryItemIds: [],
        hasStock: false,
        expiringInDays: null,
        isExpired: false,
      },
    ],
    missingIngredientNames: [missingName],
    recentlyCooked: null,
  };
}

async function renderManual(results: Recommendation[], partial = false) {
  const user = userEvent.setup();
  vi.spyOn(api.recipe, 'recommend').mockImplementation(async (input) =>
    input.mode === 'manual' ? { results, partial } : { results: [], partial: false },
  );
  render(renderFullApp(createTestQueryClient(), '/recommend'));
  await user.click(await screen.findByRole('tab', { name: '选主食材' }));
  await user.click(await screen.findByRole('button', { name: '番茄' }));
  await user.click(screen.getByRole('button', { name: '鸡蛋' }));
  await waitFor(() =>
    expect(api.recipe.recommend).toHaveBeenLastCalledWith(
      {
        mode: 'manual',
        ingredientIds: ['tomato', 'egg'],
      },
      expect.any(AbortSignal),
    ),
  );
  return user;
}

function precedes(first: HTMLElement, second: HTMLElement): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

describe('手动推荐分区', () => {
  it('按每项 matchKind 分组，完整在前且各组保留服务端顺序，不依赖汇总 partial', async () => {
    const fullB = recommendation('full-b', '番茄蛋汤', 'full');
    const fullA = recommendation('full-a', '番茄炒蛋', 'full');
    const partialB = recommendation('partial-b', '番茄拌奶酪', 'partial');
    const partialA = recommendation('partial-a', '奶酪焗番茄', 'partial');
    await renderManual([partialB, fullB, partialA, fullA], false);

    const full = await screen.findByRole('region', { name: '完整匹配 2 道' });
    const partial = screen.getByRole('region', { name: '部分匹配 · 备选菜谱 2 道' });
    expect(
      within(full).getByRole('heading', { name: '完整匹配 2 道', level: 2 }),
    ).toBeInTheDocument();
    expect(
      within(partial).getByRole('heading', { name: '部分匹配 · 备选菜谱 2 道', level: 2 }),
    ).toBeInTheDocument();
    expect(precedes(full, partial)).toBe(true);
    expect(full).not.toHaveClass('border-t');
    expect(partial).toHaveClass('border-t', 'border-border');
    expect(within(full).getByText(/包含全部所选主食材，不代表库存齐全/)).toBeInTheDocument();
    expect(within(partial).getByText(/仅包含部分所选主食材/)).toBeInTheDocument();

    const fullButtons = within(full).getAllByRole('button');
    expect(fullButtons).toHaveLength(2);
    expect(
      precedes(
        within(full).getByRole('button', { name: /番茄蛋汤/ }),
        within(full).getByRole('button', { name: /番茄炒蛋/ }),
      ),
    ).toBe(true);
    expect(within(partial).getAllByRole('button')).toHaveLength(2);
    expect(
      precedes(
        within(partial).getByRole('button', { name: /番茄拌奶酪/ }),
        within(partial).getByRole('button', { name: /奶酪焗番茄/ }),
      ),
    ).toBe(true);
    const fullCard = within(full).getByRole('button', { name: /番茄蛋汤/ });
    expect(within(fullCard).getByText('鸡蛋 缺')).toBeInTheDocument();
    const partialCard = within(partial).getByRole('button', { name: /番茄拌奶酪/ });
    expect(within(partialCard).getByText('缺 1 项')).toBeInTheDocument();
    expect(within(partialCard).getByText('奶酪 缺')).toBeInTheDocument();
    expect(screen.queryByText(/下面还有标着/)).not.toBeInTheDocument();
  });

  it('只有完整匹配时隐藏部分标题和分隔线，即使汇总 partial 为 true', async () => {
    await renderManual([recommendation('full', '番茄炒蛋', 'full')], true);
    const full = await screen.findByRole('region', { name: '完整匹配 1 道' });
    expect(full).not.toHaveClass('border-t');
    expect(screen.queryByRole('heading', { name: /部分匹配/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/下面还有标着/)).not.toBeInTheDocument();
    expect(within(full).getByRole('button', { name: /番茄炒蛋/ })).toBeInTheDocument();
  });

  it('只有部分匹配时不留空完整分区，也不显示无意义的分隔线', async () => {
    await renderManual([recommendation('partial', '番茄拌奶酪', 'partial')]);
    const partial = await screen.findByRole('region', { name: '部分匹配 · 备选菜谱 1 道' });
    expect(partial).not.toHaveClass('border-t');
    expect(screen.queryByRole('heading', { name: /^完整匹配/ })).not.toBeInTheDocument();
    expect(within(partial).getByText('奶酪 缺')).toBeInTheDocument();
  });

  it('空结果保留原有空态和库存入口，不显示空分区', async () => {
    await renderManual([]);
    expect(await screen.findByText('没有匹配的菜谱')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '去看库存' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /完整匹配|部分匹配/ })).not.toBeInTheDocument();
  });

  it('未选食材时给出无数量阈值的引导，不请求手动推荐', async () => {
    const user = userEvent.setup();
    render(renderFullApp(createTestQueryClient(), '/recommend'));
    await user.click(await screen.findByRole('tab', { name: '选主食材' }));
    expect(await screen.findByText('先选几样主食材')).toBeInTheDocument();
    expect(screen.getByText(/部分匹配的备选在下方分区展示/)).toBeInTheDocument();
    expect(screen.queryByText(/不够时|完整匹配的菜谱不够/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /完整匹配|部分匹配/ })).not.toBeInTheDocument();
    expect(api.recipe.recommend).not.toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'manual' }),
    );
  });

  it('菜谱详情返回时恢复 URL 中的推荐模式和多选食材', async () => {
    const result = recommendation('recipe-full', '番茄鸡蛋汤', 'full');
    vi.spyOn(api.recipe, 'get').mockResolvedValue(result.recipe);
    const recommend = vi.spyOn(api.recipe, 'recommend').mockResolvedValue({ results: [result], partial: false });
    const user = await renderManual([result]);

    await user.click(await screen.findByRole('button', { name: /番茄鸡蛋汤/ }));
    expect(await screen.findByRole('heading', { name: '番茄鸡蛋汤', level: 1 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '返回' }));

    expect(await screen.findByRole('tab', { name: '选主食材' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: '番茄' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '鸡蛋' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() =>
      expect(recommend).toHaveBeenLastCalledWith(
        { mode: 'manual', ingredientIds: ['tomato', 'egg'] },
        expect.any(AbortSignal),
      ),
    );
  });

  it.each(['full', 'partial'] as const)('%s 分区卡片仍可进入对应菜谱详情', async (kind) => {
    const result = recommendation(`recipe-${kind}`, '番茄测试菜谱', kind);
    const getRecipe = vi.spyOn(api.recipe, 'get').mockResolvedValue(result.recipe);
    const user = await renderManual([result]);
    await user.click(await screen.findByRole('button', { name: /番茄测试菜谱/ }));
    expect(
      await screen.findByRole('heading', { name: '番茄测试菜谱', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText('将食材放入锅中煮熟。')).toBeInTheDocument();
    expect(getRecipe).toHaveBeenCalledWith(`recipe-${kind}`, expect.any(AbortSignal));
  });
});

describe('临期推荐保持原样', () => {
  it('仍按响应顺序显示单个列表，不增加完整/部分分区', async () => {
    vi.spyOn(api.recipe, 'recommend').mockResolvedValue({
      results: [
        recommendation('partial', '番茄拌奶酪', 'partial'),
        recommendation('full', '番茄炒蛋', 'full'),
      ],
      partial: true,
    });
    render(renderFullApp(createTestQueryClient(), '/recommend'));
    const first = await screen.findByRole('button', { name: /番茄拌奶酪/ });
    expect(precedes(first, screen.getByRole('button', { name: /番茄炒蛋/ }))).toBe(true);
    expect(screen.queryByRole('heading', { name: /完整匹配|部分匹配/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('list')).toHaveLength(1);
    expect(screen.getByText(/下面还有标着/)).toBeInTheDocument();
  });
});
