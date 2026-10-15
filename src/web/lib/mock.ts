import type {
  ConsumptionEvent,
  ConsumptionInput,
  ConsumptionItem,
  Ingredient,
  IngredientMatch,
  InventoryCreateInput,
  InventoryItem,
  OcrCandidates,
  RecommendInput,
  Recommendation,
  Recipe,
  SessionResponse,
} from '../../shared/types';
import { ApiRequestError, type ApiClient } from './client';
import {
  seedConsumptionEvents,
  seedIngredients,
  seedInventory,
  seedRecipes,
} from './fixtures';

/**
 * 原型阶段的内存实现。屏幕只依赖 `ApiClient` 接口，因此这里的数据形状
 * 与 `http.ts` 完全一致，切换实现不需要改任何屏幕。
 *
 * 原型数据只活在内存里，刷新即重置——这是有意的：mock 不是数据源。
 *
 * M1 边界：这里实现的是「让全流程可点通」的行为——推荐排序、扣减、
 * 撤销——但持久化与完整业务规则属于 M2–M4 的后端。
 */

// mock 账密从环境变量读取（与 `.env` 同名变量 APP_USERNAME/APP_PASSWORD 对应，
// 前缀 VITE_ 是 vite 注入前端的必要条件）；未配置时回退到开发默认值。
const MOCK_USERNAME = import.meta.env?.VITE_MOCK_USERNAME ?? 'admin';
const MOCK_PASSWORD = import.meta.env?.VITE_MOCK_PASSWORD ?? 'dev-password';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** 「最近做过」标记固定保留 14 天（prd.md）。 */
const RECENTLY_COOKED_MS = 14 * 24 * 60 * 60 * 1000;

type MockState = {
  items: InventoryItem[];
  recipes: Recipe[];
  ingredients: Ingredient[];
  events: ConsumptionEvent[];
  session: { username: string; expiresAt: string } | null;
};

function createState(): MockState {
  return {
    items: seedInventory(),
    recipes: seedRecipes(),
    ingredients: seedIngredients(),
    events: seedConsumptionEvents(),
    session: null,
  };
}

/** 今天的 UTC 零点毫秒数——日期一律按日历语义比较，不引入时区漂移。 */
function todayUtcMidnight(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/** `YYYY-MM-DD` 到今天的天数差；负数 = 已过期。 */
function daysUntil(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) {
    throw new Error(`日期格式错误：${date}`);
  }
  return Math.round((Date.UTC(y, m - 1, d) - todayUtcMidnight()) / 86_400_000);
}

export function createMockApi() {
  const state = createState();

  const authenticated = (): SessionResponse => {
    if (!state.session) return { status: 'anonymous', username: null, expiresAt: null };
    return {
      status: 'authenticated',
      username: state.session.username,
      expiresAt: state.session.expiresAt,
    };
  };

  const requireSession = (): void => {
    if (!state.session || state.session.expiresAt <= new Date().toISOString()) {
      state.session = null;
      throw new ApiRequestError('unauthorized', '登录已过期，请重新登录', 401);
    }
  };

  const inStockItems = (ingredientId: string): InventoryItem[] =>
    state.items
      .filter((item) => item.ingredientId === ingredientId && item.quantity > 0)
      // 有到期日的在前，同日内创建早的在前——临期优先选用。
      .sort((a, b) => {
        if (a.expiryDate === b.expiryDate) return a.createdAt.localeCompare(b.createdAt);
        if (a.expiryDate === null) return 1;
        if (b.expiryDate === null) return -1;
        return a.expiryDate.localeCompare(b.expiryDate);
      });

  const ingredientName = (id: string): string =>
    state.ingredients.find((ing) => ing.id === id)?.name ?? id;

  /** 事件对食材的「临期天数」：取该食材库存中最先到期的一件。过期也算——不隐藏、不排除。 */
  const matchFor = (ingredientId: string): IngredientMatch => {
    const items = inStockItems(ingredientId);
    const soonest = items.find((item) => item.expiryDate !== null);
    const expiringInDays = soonest?.expiryDate ? daysUntil(soonest.expiryDate) : null;
    return {
      ingredientId,
      name: ingredientName(ingredientId),
      inventoryItemIds: items.map((item) => item.id),
      hasStock: items.length > 0,
      expiringInDays,
      isExpired: expiringInDays !== null && expiringInDays < 0,
    };
  };

  /** 生效中的扣减（未被撤销）在 14 天内 → 「最近做过」。撤销时不覆盖原记录。 */
  const undoneEventIds = new Set(
    state.events
      .filter((event) => event.reversesEventId !== null)
      .map((event) => event.reversesEventId),
  );
  const recentlyCookedIds = new Set(
    state.events
      .filter(
        (event) =>
          event.status === 'applied' &&
          event.reversesEventId === null &&
          !undoneEventIds.has(event.id) &&
          Date.now() - Date.parse(event.occurredAt) < RECENTLY_COOKED_MS,
      )
      .map((event) => event.recipeId),
  );
  const recentlyCookedFor = (recipeId: string): Recommendation['recentlyCooked'] => {
    if (!recentlyCookedIds.has(recipeId)) return null;
    const occurredAt = state.events.find((event) => event.recipeId === recipeId)?.occurredAt;
    const base = occurredAt ? Date.parse(occurredAt) : Date.now();
    return { expiresAt: new Date(base + RECENTLY_COOKED_MS).toISOString() };
  };

  const api = {
    auth: {
      login: async (input: { username: string; password: string }) => {
        if (input.username !== MOCK_USERNAME || input.password !== MOCK_PASSWORD) {
          throw new ApiRequestError('unauthorized', '用户名或密码不正确', 401);
        }
        state.session = {
          username: input.username,
          expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
        };
        return authenticated();
      },
      logout: async () => {
        state.session = null;
        return authenticated();
      },
      session: async () => authenticated(),
    },

    ingredients: {
      list: async (): Promise<Ingredient[]> => {
        requireSession();
        return state.ingredients;
      },
    },

    inventory: {
      list: async (): Promise<InventoryItem[]> => {
        requireSession();
        // 与后端同一规则：数量为 0 的行从当前列表隐藏；无到期日的排最后。
        return state.items
          .filter((item) => item.quantity > 0)
          .sort((a, b) => {
            if (a.expiryDate === b.expiryDate) return a.createdAt.localeCompare(b.createdAt);
            if (a.expiryDate === null) return 1;
            if (b.expiryDate === null) return -1;
            return a.expiryDate.localeCompare(b.expiryDate);
          });
      },
      create: async (input: InventoryCreateInput): Promise<InventoryItem> => {
        requireSession();
        const now = new Date().toISOString();
        // 商品名到规范化食材的映射是数据层职责（真实实现里走别名表）：
        // 精确或包含都算命中，如「小葱」→ 葱。
        const matched = state.ingredients.find(
          (ing) => input.displayName === ing.name || input.displayName.includes(ing.name),
        );
        const item: InventoryItem = {
          id: `inv-${Math.random().toString(36).slice(2, 10)}`,
          displayName: input.displayName,
          ingredientId: input.ingredientId ?? matched?.id ?? null,
          quantity: input.quantity,
          unit: input.unit,
          productionDate: input.productionDate ?? null,
          expiryDate: input.expiryDate ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.items.push(item);
        return item;
      },
    },

    recipe: {
      get: async (id: string): Promise<Recipe> => {
        requireSession();
        const recipe = state.recipes.find((r) => r.id === id);
        if (!recipe) throw new ApiRequestError('not_found', '找不到这条菜谱，可能已下架', 404);
        return recipe;
      },

      recommend: async (input: RecommendInput) => {
        requireSession();
        const selected = new Set(input.ingredientIds);
        const build = (recipe: Recipe, selectedOnly: boolean): Recommendation => {
          const mapped = recipe.ingredients.filter((ing) => ing.ingredientId !== null);
          const matches = mapped.map((ing) => matchFor(ing.ingredientId as string));
          const hitIds = new Set(mapped.map((ing) => ing.ingredientId));

          if (input.mode === 'manual' && selectedOnly) {
            // 手动多选：full = 菜谱包含全部所选主食材。
            const missingIngredientNames = [...selected]
              .filter((id) => !hitIds.has(id))
              .map(ingredientName);
            return {
              recipe,
              matches,
              missingIngredientNames,
              matchKind: missingIngredientNames.length === 0 ? 'full' : 'partial',
              recentlyCooked: recentlyCookedFor(recipe.id),
            };
          }
          // 临期模式（及 expiring 语义）：按库存现状标注有/缺。
          const missingIngredientNames = matches
            .filter((match) => !match.hasStock)
            .map((match) => match.name);
          return {
            recipe,
            matches,
            missingIngredientNames,
            matchKind: missingIngredientNames.length === 0 ? 'full' : 'partial',
            recentlyCooked: recentlyCookedFor(recipe.id),
          };
        };

        const results = state.recipes.map((recipe) => build(recipe, true));
        // 排序：完整匹配在前；同组内按最先到期天数升序（无到期日的最后）。
        // 「最近做过」不参与排序——标记不隐藏也不重排（prd.md）。
        const kindRank = (r: Recommendation): number => (r.matchKind === 'full' ? 0 : 1);
        const expiryRank = (r: Recommendation): number => {
          const days: number[] = [];
          for (const m of r.matches) {
            if (m.hasStock && m.expiringInDays !== null && m.expiringInDays >= 0) {
              days.push(m.expiringInDays);
            }
          }
          return days.length === 0 ? Number.MAX_SAFE_INTEGER : Math.min(...days);
        };
        results.sort((a, b) => {
          const kindDiff = kindRank(a) - kindRank(b);
          return kindDiff !== 0 ? kindDiff : expiryRank(a) - expiryRank(b);
        });
        const partial = results.some((r) => r.matchKind === 'partial');
        return { results, partial };
      },
    },

    consumption: {
      confirm: async (input: ConsumptionInput): Promise<ConsumptionEvent> => {
        requireSession();
        const now = new Date().toISOString();
        const items: ConsumptionItem[] = [];
        for (const entry of input.items) {
          const target = state.items.find((i) => i.id === entry.inventoryItemId);
          if (!target || target.quantity <= 0) {
            throw new ApiRequestError('validation_failed', '库存里没有这件商品了，请刷新后重试', 422);
          }
          // 扣减单位必须与库存单位一致；不做单位换算（prd.md）。
          if (target.unit !== entry.unit) {
            throw new ApiRequestError('validation_failed', `${target.displayName} 的单位已变化，请刷新后重试`, 422);
          }
          target.quantity = Math.max(0, target.quantity - entry.quantity);
          target.updatedAt = now;
          items.push({
            inventoryItemId: target.id,
            quantity: entry.quantity,
            unit: entry.unit,
          });
        }
        const event: ConsumptionEvent = {
          id: `evt-${Math.random().toString(36).slice(2, 10)}`,
          recipeId: input.recipeId,
          recipeTitle: input.recipeTitle,
          status: 'applied',
          items,
          reversesEventId: null,
          occurredAt: now,
        };
        state.events.push(event);
        return event;
      },

      undo: async (eventId: string): Promise<ConsumptionEvent> => {
        requireSession();
        const event = state.events.find((e) => e.id === eventId);
        if (!event || event.reversesEventId !== null) {
          throw new ApiRequestError('not_found', '找不到这条扣减记录', 404);
        }
        const alreadyUndone = state.events.some((e) => e.reversesEventId === eventId);
        if (alreadyUndone) {
          throw new ApiRequestError('conflict', '这条记录已经撤销过了', 409);
        }
        // 撤销 = 加回原数量并新增撤销记录；不覆盖、不改写原事件。
        for (const entry of event.items) {
          const target = state.items.find((i) => i.id === entry.inventoryItemId);
          if (target) {
            target.quantity += entry.quantity;
            target.updatedAt = new Date().toISOString();
          }
        }
        const undoEvent: ConsumptionEvent = {
          id: `evt-${Math.random().toString(36).slice(2, 10)}`,
          recipeId: event.recipeId,
          recipeTitle: event.recipeTitle,
          status: 'undone',
          items: event.items,
          reversesEventId: event.id,
          occurredAt: new Date().toISOString(),
        };
        state.events.push(undoEvent);
        return undoEvent;
      },

      history: async (): Promise<ConsumptionEvent[]> => {
        requireSession();
        return [...state.events].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
      },
    },

    ocr: {
      recognize: async (_file: File): Promise<OcrCandidates> => {
        requireSession();
        throw new ApiRequestError('not_implemented', '拍照识别尚未开放，请手动填写。', 501);
      },
    },

    system: {
      health: async () => ({
        status: 'ok' as const,
        migrationVersion: 0,
        uptimeSeconds: 0,
      }),
    },
  } satisfies ApiClient;

  return api;
}
