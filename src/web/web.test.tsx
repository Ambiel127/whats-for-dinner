import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InventoryApi } from './lib/client';
import type * as LibModule from './lib';

/**
 * 屏幕测试一律走 `api.mock`，不发任何网络请求。
 * 这里 mock 掉整个 `api` 模块，并按需替换库存列表的行为。
 */

const listMock = vi.fn<InventoryApi['list']>();
const recommendMock = vi.fn<(input: { mode: 'expiring' | 'manual'; ingredientIds: string[] }) => Promise<unknown>>();
let mockRecipeRecommend: (input: { mode: 'expiring' | 'manual'; ingredientIds: string[] }) => Promise<unknown> = () => Promise.resolve({ results: [] });
/** 真实 mock 的库存 list（fixtures 种子数据），供需要完整行为语义的用例透传。 */
let mockInventoryList: InventoryApi['list'] = () => Promise.resolve([]);
vi.mock('./lib', async (importOriginal) => {
  // 展开真实模块：`ApiRequestError`、`errorMessage` 等被屏幕直接 import 的
  // 导出必须存在。`isolate: false` 下 mock 注册表按 worker 共享，少一个导出
  // 就会在别的测试文件里报「No X export is defined on the mock」。
  const actual = await importOriginal<typeof LibModule>();
  const { createMockApi } = await import('./lib/mock');
  const mock = createMockApi();
  mockRecipeRecommend = mock.recipe.recommend;
  mockInventoryList = mock.inventory.list;
  return {
    ...actual,
    api: {
      ...mock,
      inventory: { ...mock.inventory, list: listMock },
      recipe: { ...mock.recipe, recommend: recommendMock },
    },
    setUnauthorizedListener: () => {},
  };
});

const { createTestQueryClient, renderFullApp } = await import('./test-utils');
const { api } = await import('./lib');

// 与 mock 的账密同源：`src/web/lib/mock.ts` 读取同样的 VITE_MOCK_* 变量。
// 这样无论仓库里有没有被 gitignore 的 `.env`，测试与 mock 都取到同一组值。
const USERNAME = import.meta.env.VITE_MOCK_USERNAME ?? 'admin';
const PASSWORD = import.meta.env.VITE_MOCK_PASSWORD ?? 'dev-password';

function renderAt(path: string) {
  return render(renderFullApp(createTestQueryClient(), path));
}

async function signIn(): Promise<void> {
  await api.auth.login({ username: USERNAME, password: PASSWORD });
}

beforeEach(async () => {
  listMock.mockReset();
  recommendMock.mockReset();
  recommendMock.mockResolvedValue({ results: [] });
  // mock 是模块级单例，测试之间必须重置会话，否则登录态会泄漏。
  await api.auth.logout();
});

describe('登录页', () => {
  it('登录后跳转到首页', async () => {
    const user = userEvent.setup();
    listMock.mockResolvedValue([]);
    renderAt('/login');

    await user.type(screen.getByLabelText('用户名'), USERNAME);
    await user.type(screen.getByLabelText('密码'), PASSWORD);
    await user.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByRole('heading', { name: '今晚吃啥' })).toBeInTheDocument();
  });

  it('凭据错误时显示可行动的错误，且不清空已填内容', async () => {
    const user = userEvent.setup();
    renderAt('/login');

    await user.type(screen.getByLabelText('用户名'), USERNAME);
    await user.type(screen.getByLabelText('密码'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: '登录' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('用户名或密码不正确');

    // 输入内容保留，用户只需要改密码，不需要重新填一遍。
    expect(screen.getByLabelText('用户名')).toHaveValue(USERNAME);
    expect(screen.getByLabelText('密码')).toHaveValue('wrong-password');
  });

  it('登录按钮使用 ≥44px 的触控高度', () => {
    renderAt('/login');
    expect(screen.getByRole('button', { name: '登录' }).className).toContain('h-touch-lg');
  });
});

describe('首页四态', () => {
  it('会话未知时显示检查提示，而不是白屏', async () => {
    const session = vi.spyOn(api.auth, 'session').mockImplementation(
      () => new Promise(() => {}),
    );
    renderAt('/');

    expect(await screen.findByText('正在检查登录状态…')).toBeInTheDocument();
    session.mockRestore();
  });

  it('空库存显示空态与下一步说明', async () => {
    await signIn();
    listMock.mockResolvedValue([]);
    renderAt('/');

    expect(await screen.findByText('还没有库存')).toBeInTheDocument();
  });

  it('有库存时展示真实 mock 推荐的卡片流，并将库存食材标为「有」', async () => {
    await signIn();
    // 推荐用真实 mock 实现（快照库内西兰花/鸡蛋等 seed 库存），
    // 只有库存 list 被替换；beforeEach 里的默认空 results 不适用本例。
    recommendMock.mockImplementation(
      (input: { mode: 'expiring' | 'manual'; ingredientIds: string[] }) => mockRecipeRecommend(input),
    );
    listMock.mockResolvedValue([
      {
        id: 'i1',
        displayName: '西兰花',
        ingredientId: 'ing-broccoli',
        quantity: 1,
        unit: '颗',
        productionDate: null,
        expiryDate: '2099-10-16',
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

    // 首页是推荐结果驱动的卡片流：库存计数来自真实 list，卡片来自推荐。
    expect(await screen.findByText(/库存 2 件/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /蒜蓉西兰花/ })).toBeInTheDocument();
    // 状态不能只靠颜色：库存命中必须有文字标签。
    expect(screen.getByText('西兰花 有')).toBeInTheDocument();
  });

  it('推荐失败时显示错误与重试按钮，而不是白屏', async () => {
    const user = userEvent.setup();
    await signIn();
    listMock.mockResolvedValue([
      {
        id: 'i1',
        displayName: '西兰花',
        ingredientId: 'ing-broccoli',
        quantity: 1,
        unit: '颗',
        productionDate: null,
        expiryDate: '2099-10-16',
        createdAt: '2026-10-14T00:00:00.000Z',
        updatedAt: '2026-10-14T00:00:00.000Z',
      },
    ]);
    recommendMock.mockRejectedValue(new Error('网络连接失败，请检查网络后重试'));
    renderAt('/');

    // 读操作会重试一次（指数退避约 1s），因此这里要等过重试窗口。
    expect(
      await screen.findByText('网络连接失败，请检查网络后重试', {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    recommendMock.mockResolvedValue({ results: [] });
    await user.click(screen.getByRole('button', { name: '重试' }));

    expect(await screen.findByText('还没有可推荐的菜谱')).toBeInTheDocument();
  }, 15_000);
});

describe('受保护路由', () => {
  it('未登录访问首页会回到登录页', async () => {
    renderAt('/');

    expect(await screen.findByLabelText('用户名')).toBeInTheDocument();
  });
});

// ---------- 以下用例透传真实 mock（fixtures 种子数据）覆盖 Must-be-tested：
// 推荐排序与缺失标注、同单位预填/异单位不预填、撤销回滚可见、过期仍显示。
// 注意 mock 是模块级单例：确认扣减/撤销会改种子库存，用例顺序即前置条件。

/** 卡片 a 是否在卡片 b 之前（排序断言用，不依赖 CSS）。 */
function precedes(a: HTMLElement, b: HTMLElement): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

describe('推荐排序与标注（mock 种子数据）', () => {
  beforeEach(() => {
    recommendMock.mockImplementation(
      (input: { mode: 'expiring' | 'manual'; ingredientIds: string[] }) =>
        mockRecipeRecommend(input),
    );
  });

  it('full 在 partial 之前，缺失项有文字标注，最近做过不改变排序', async () => {
    await signIn();
    listMock.mockImplementation(() => mockInventoryList());
    renderAt('/');

    expect(await screen.findByText(/库存 8 件/)).toBeInTheDocument();
    const garlicBroccoli = screen.getByRole('button', { name: /蒜蓉西兰花/ });
    const tomatoEgg = screen.getByRole('button', { name: /番茄炒蛋/ });
    const tomatoNoodle = screen.getByRole('button', { name: /番茄鸡蛋面/ });
    const pepperPotato = screen.getByRole('button', { name: /青椒土豆丝/ });
    const tomatoBeef = screen.getByRole('button', { name: /番茄牛腩/ });

    // 完整匹配在前：蒜蓉西兰花、番茄炒蛋库存齐。
    expect(precedes(garlicBroccoli, tomatoNoodle)).toBe(true);
    expect(precedes(tomatoEgg, tomatoNoodle)).toBe(true);
    // 部分匹配组内按最先到期天数升序：番茄牛腩（2 天）在青椒土豆丝（5 天）前。
    expect(precedes(tomatoBeef, pepperPotato)).toBe(true);

    // 缺失项不能只靠颜色：必须有「缺」文字；部分匹配卡有数量标注。
    expect(screen.getByText('面条 缺')).toBeInTheDocument();
    expect(screen.getByText('牛腩 缺')).toBeInTheDocument();
    // 三个部分匹配菜谱各缺 1 项：面条、青椒、牛腩。
    expect(screen.getAllByText('缺 1 项')).toHaveLength(3);

    // 最近做过只是标记：不置顶也不消失（番茄炒蛋两天前做过）。
    expect(screen.getByText('最近做过')).toBeInTheDocument();
  });

  it('过期商品仍出现在库存列表且有可读状态', async () => {
    await signIn();
    listMock.mockImplementation(() => mockInventoryList());
    renderAt('/inventory');

    expect(await screen.findByText('全脂牛奶')).toBeInTheDocument();
    expect(screen.getByText('已过期 2 天')).toBeInTheDocument();
    expect(screen.getByText(/1 盒 · 到期日 /)).toBeInTheDocument();
  });
});

describe('菜谱详情与扣减确认（mock 种子数据）', () => {
  it('详情展示完整步骤、署名与缺少标注；同单位预填、异单位不预填', async () => {
    const user = userEvent.setup();
    await signIn();
    listMock.mockImplementation(() => mockInventoryList());
    renderAt('/recipes/recipe-pepper-potato');

    expect(await screen.findByText('原创菜谱')).toBeInTheDocument();
    expect(
      await screen.findByText('土豆去皮切丝，清水浸泡去淀粉。'),
    ).toBeInTheDocument();
    // 未入库食材有「缺少」文字标注（青椒未入库）。
    expect(screen.getByText('青椒')).toBeInTheDocument();
    expect(screen.getByText('缺少')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '做这道菜' }));

    // 同单位：土豆（个/个）预填菜谱数量。
    expect(await screen.findByLabelText('土豆 数量')).toHaveValue(2);
    // 异单位：库存按「瓶」、菜谱按「勺」——不换算，留空，只给参考文案。
    expect(screen.getByLabelText('陈醋 数量')).toHaveValue(null);
    expect(screen.getByText(/菜谱参考：.*1 勺/)).toBeInTheDocument();

    // 取消不产生任何扣减。
    await user.click(screen.getByRole('button', { name: '取消，不扣了' }));
    expect(
      await screen.findByText('土豆去皮切丝，清水浸泡去淀粉。'),
    ).toBeInTheDocument();
    const untouched = await mockInventoryList();
    expect(untouched.find((item) => item.displayName === '土豆')?.quantity).toBe(4);
  });
});

describe('做菜记录与撤销（mock 种子数据）', () => {
  it('撤销加回库存数量，原记录仍可见并标记已撤销', async () => {
    const user = userEvent.setup();
    await signIn();
    listMock.mockImplementation(() => mockInventoryList());
    renderAt('/history');

    // 种子：番茄炒蛋（生效）、蒜蓉西兰花（生效）+ 一条撤销记录（徽标 ×1）。
    expect(await screen.findByText('番茄炒蛋')).toBeInTheDocument();
    expect(screen.getAllByText('已撤销')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: '撤销 番茄炒蛋 的扣减' }));

    // 原记录不消失，新增一条撤销记录：撤销徽标变 3 处。
    // 撤销记录从种子 1 条变 2 条（evt-3 + 新增）。
    expect((await screen.findAllByText(/已将上方数量加回库存/)).length === 2).toBe(true);
    expect(screen.getAllByText('已撤销')).toHaveLength(3);

    // 数量回滚：番茄 5 − 2（种子事件）之后满额加回。
    const rolled = await mockInventoryList();
    expect(rolled.find((item) => item.displayName === '番茄')?.quantity).toBe(7);
  });

  it('确认扣减跳回详情，扣减后的库存数量生效', async () => {
    // 依赖上一条用例后的库存状态（番茄 7 → −2 = 5）。
    const user = userEvent.setup();
    await signIn();
    listMock.mockImplementation(() => mockInventoryList());
    renderAt('/recipes/recipe-tomato-egg/consume');

    expect(await screen.findByLabelText('番茄 数量')).toHaveValue(2);
    await user.click(screen.getByRole('button', { name: '确认扣减' }));

    await user.click(await screen.findByRole('button', { name: '返回菜谱' }));
    expect(
      await screen.findByText('番茄去蒂切块，鸡蛋打散加少许盐。'),
    ).toBeInTheDocument();
    const items = await mockInventoryList();
    expect(items.find((item) => item.displayName === '番茄')?.quantity).toBe(5);
  });
});

describe('库存表单：单位随食材联动', () => {
  // 「头」只来自常用食材目录（蒜的默认单位），不在 COMMON_UNITS 里，
  // 因此找到它就说明食材列表已加载完成。
  const ingredientsLoaded = () => screen.findByRole('button', { name: '单位设为 头' });

  it('换一个已录入的食材时，自动补全的单位跟着变', async () => {
    const user = userEvent.setup();
    await signIn();
    listMock.mockResolvedValue([]);
    renderAt('/inventory/new');
    await ingredientsLoaded();

    const name = screen.getByLabelText(/商品 \/ 食材名称/);
    const unit = screen.getByLabelText('单位');

    await user.type(name, '番茄');
    await user.tab();
    expect(unit).toHaveValue('个');

    // 换成另一个已录入的食材：单位必须跟着变，而不是停在上一件的「个」。
    await user.clear(name);
    await user.type(name, '豆腐');
    await user.tab();
    expect(unit).toHaveValue('盒');
  });

  it('离开后才完成的保存不把用户导航拉回库存列表', async () => {
    const user = userEvent.setup();
    await signIn();
    listMock.mockResolvedValue([]);
    renderAt('/inventory');
    await user.click(await screen.findByRole('button', { name: '手动添加' }));

    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const createInventory = api.inventory.create;
    const create = vi.spyOn(api.inventory, 'create').mockImplementation(async (input) => {
      await gate;
      return createInventory(input);
    });
    await user.type(screen.getByLabelText(/商品 \/ 食材名称/), '延迟保存商品');
    await user.type(screen.getByLabelText('数量（近似）'), '2');
    await user.type(screen.getByLabelText('单位'), '个');
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: '返回' }));
    expect(await screen.findByRole('heading', { name: '我的库存' })).toBeInTheDocument();
    release();
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('heading', { name: '我的库存' })).toBeInTheDocument();
  });

  it('用户手填/手选过的单位不会被名称补全覆盖', async () => {
    const user = userEvent.setup();
    await signIn();
    listMock.mockResolvedValue([]);
    renderAt('/inventory/new');
    await ingredientsLoaded();

    const name = screen.getByLabelText(/商品 \/ 食材名称/);
    const unit = screen.getByLabelText('单位');

    await user.click(screen.getByRole('button', { name: '单位设为 瓶' }));
    await user.type(name, '鸡蛋');
    await user.tab();

    expect(unit).toHaveValue('瓶');
  });
});
