import type {
  ConsumptionEvent,
  ConsumptionInput,
  ConsumptionItem,
  Ingredient,
  IngredientCreateInput,
  IngredientMatch,
  IngredientUpdateInput,
  InventoryCreateInput,
  InventoryItem,
  InventoryUpdateInput,
  OcrCandidates,
  RecommendInput,
  Recommendation,
  Recipe,
  RecipeImportFailure,
  RecipeImportInput,
  RecipeImportRequest,
  RecipeImportResult,
  SessionResponse,
} from '../../shared/types';
import { normalizeIngredientName } from '../../shared/ingredient-names';
import { isKitchenTool, stripAnnotations } from '../../shared/kitchen-tools';
import { isPantryStaple } from '../../shared/pantry-staples';
import { KNOWN_RECIPE_LICENSES, RecipeImportInputSchema } from '../../shared/schemas';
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

/** 原型阶段的菜谱 id 生成器：进程内递增，保证同一次会话里不重复。 */
let recipeSeq = 0;
function newRecipeId(): string {
  recipeSeq += 1;
  return `recipe-local-${recipeSeq}`;
}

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

/**
 * `rawText` 形如「盐 适量」「密封袋」——调味品/工具判定要拿名字本身，
 * 不是整行。逐段判定，与 `kitchen-tools.ts` 的分隔符约定一致。
 *
 * 与服务端 `recommend/service.ts` 同一规则：工具行与基础调味品展示但
 * 不参与 full/partial 判定。原型不跟着变的话，同一个菜谱在 mock 里显示
 * 「缺 1 项」、上线后却是完整匹配。
 */
function isIgnorableIngredient(rawText: string): boolean {
  const candidates = [rawText, ...rawText.split(/[\s=＝、,，/／]+/)];
  return candidates.some(
    (part) => part !== '' && (isKitchenTool(part) || isPantryStaple(part)),
  );
}

/** 展示用的食材名：`rawText` 里的第一个词（「盐 适量」→「盐」）。 */
function ingredientLabel(rawText: string): string {
  const cleaned = stripAnnotations(rawText);
  const [first] = cleaned.split(/[\s=＝]+/);
  return first !== undefined && first !== '' ? first : cleaned;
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

  /**
   * 只读解析食材名 → 词表 id。与后端一致：菜谱侧**绝不**创建食材
   * （`design.md` §5.2）。未命中返回 null，推荐时表现为「缺少食材」。
   */
  const resolveIngredientId = (name: string): string | null => {
    const normalized = normalizeIngredientName(stripAnnotations(name) || name);
    return (
      state.ingredients.find((ing) => normalizeIngredientName(ing.name) === normalized)?.id ?? null
    );
  };

  const isKnownLicense = (license: string): boolean =>
    (KNOWN_RECIPE_LICENSES as readonly string[]).some(
      (known) => known.toLowerCase() === license.trim().toLowerCase(),
    );

  /** 三条录入路径共用的唯一构造：`RecipeImportInput` → `Recipe`。 */
  const buildRecipe = (input: RecipeImportInput): Recipe => {
    const id = newRecipeId();
    return {
      id,
      source: {
        provider: input.provider.trim(),
        sourceId: (input.sourceId ?? id).trim() || id,
        title: input.title.trim(),
        url: input.sourceUrl ?? null,
        attributionText: input.attributionText.trim(),
        license: input.license.trim(),
      },
      imageUrl: input.imageUrl ?? null,
      ingredients: input.ingredients.map((ingredient) => ({
        rawText: ingredient.rawText ?? ingredient.name,
        ingredientId: resolveIngredientId(ingredient.name),
        sourceQuantity: ingredient.sourceQuantity ?? null,
        sourceUnit: ingredient.sourceUnit ?? null,
      })),
      steps: input.steps.map((text, index) => ({ index: index + 1, text })),
    };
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
        // 返回新数组：TanStack Query 的结构共享会因同一引用而跳过更新。
        return [...state.ingredients];
      },
      create: async (input: IngredientCreateInput): Promise<Ingredient> => {
        requireSession();
        const name = input.name.trim();
        // 重名判定用归一化比较，与后端 `resolveIngredientByName` 一致：
        // 「牛奶(全脂)」与「牛奶（全脂）」是同一条。
        const normalized = normalizeIngredientName(name);
        const clash = state.ingredients.find(
          (ing) => normalizeIngredientName(ing.name) === normalized,
        );
        if (clash) {
          throw new ApiRequestError('conflict', `「${clash.name}」已经在常用食材里了`, 409);
        }
        const ingredient: Ingredient = {
          id: `ing-${Math.random().toString(36).slice(2, 10)}`,
          name,
          defaultUnit: input.defaultUnit,
        };
        state.ingredients = [...state.ingredients, ingredient];
        return ingredient;
      },
      update: async (id: string, input: IngredientUpdateInput): Promise<Ingredient> => {
        requireSession();
        const existing = state.ingredients.find((ing) => ing.id === id);
        if (!existing) throw new ApiRequestError('not_found', '找不到这个食材', 404);
        const name = input.name === undefined ? existing.name : input.name.trim();
        if (name !== existing.name) {
          // 与后端一致：归一化精确比较，排除自己。
          const normalized = normalizeIngredientName(name);
          const clash = state.ingredients.find(
            (ing) => ing.id !== id && normalizeIngredientName(ing.name) === normalized,
          );
          if (clash) {
            throw new ApiRequestError('conflict', `「${clash.name}」已经在常用食材里了`, 409);
          }
        }
        // 改名/改单位只动词表本身；已关联库存商品通过 ingredientId 引用，
        // 显示名不受影响（prd.md）。
        const updated: Ingredient = {
          ...existing,
          ...(input.name === undefined ? {} : { name }),
          ...(input.defaultUnit === undefined ? {} : { defaultUnit: input.defaultUnit }),
        };
        state.ingredients = state.ingredients.map((ing) => (ing.id === id ? updated : ing));
        return updated;
      },
      remove: async (id: string): Promise<void> => {
        requireSession();
        if (!state.ingredients.some((ing) => ing.id === id)) {
          throw new ApiRequestError('not_found', '找不到这个食材', 404);
        }
        state.ingredients = state.ingredients.filter((ing) => ing.id !== id);
        // 关联库存商品的 ingredientId 置空，不级联删除库存。
        state.items = state.items.map((item) =>
          item.ingredientId === id ? { ...item, ingredientId: null } : item,
        );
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
        // 商品名到规范化食材的映射：与后端 `ensureIngredientForName` 一致——
        // 归一化精确匹配，命中则复用，未命中则自动新建一条常用食材。
        // M2 只做这一级；别名与包含匹配属 M3（`design.md` §3）。
        let ingredientId = input.ingredientId ?? null;
        if (ingredientId === null) {
          const normalized = normalizeIngredientName(input.displayName);
          const matched = state.ingredients.find(
            (ing) => normalizeIngredientName(ing.name) === normalized,
          );
          if (matched) {
            ingredientId = matched.id;
          } else {
            const created: Ingredient = {
              id: `ing-${Math.random().toString(36).slice(2, 10)}`,
              name: input.displayName.trim(),
              defaultUnit: input.unit,
            };
            state.ingredients = [...state.ingredients, created];
            ingredientId = created.id;
          }
        }
        const item: InventoryItem = {
          id: `inv-${Math.random().toString(36).slice(2, 10)}`,
          displayName: input.displayName.trim(),
          ingredientId,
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
      update: async (id: string, input: InventoryUpdateInput): Promise<InventoryItem> => {
        requireSession();
        const existing = state.items.find((entry) => entry.id === id);
        if (!existing) throw new ApiRequestError('not_found', '找不到这件商品', 404);
        // 手动更正 = 纯覆盖当前值，不写事件、不改写历史（design.md §4.1）。
        // null 清除到期日；undefined 不改动。
        const updated: InventoryItem = {
          ...existing,
          ...(input.displayName === undefined ? {} : { displayName: input.displayName.trim() }),
          ...(input.quantity === undefined ? {} : { quantity: input.quantity }),
          ...(input.unit === undefined ? {} : { unit: input.unit }),
          ...(input.expiryDate === undefined ? {} : { expiryDate: input.expiryDate }),
          updatedAt: new Date().toISOString(),
        };
        state.items = state.items.map((entry) => (entry.id === id ? updated : entry));
        return updated;
      },
      remove: async (id: string): Promise<void> => {
        requireSession();
        if (!state.items.some((entry) => entry.id === id)) {
          throw new ApiRequestError('not_found', '找不到这件商品', 404);
        }
        const hasHistory = state.events.some((event) =>
          event.items.some((entry) => entry.inventoryItemId === id),
        );
        if (hasHistory) {
          throw new ApiRequestError(
            'conflict',
            '这件商品有扣减或撤销记录，不能删除；可以把它数量改为 0 从列表隐藏',
            409,
          );
        }
        state.items = state.items.filter((entry) => entry.id !== id);
      },
    },

    recipe: {
      list: async (): Promise<Recipe[]> => {
        requireSession();
        // 返回新数组：TanStack Query 的结构共享会因同一引用而跳过更新。
        return [...state.recipes];
      },

      get: async (id: string): Promise<Recipe> => {
        requireSession();
        const recipe = state.recipes.find((r) => r.id === id);
        if (!recipe) throw new ApiRequestError('not_found', '找不到这条菜谱，可能已下架', 404);
        return recipe;
      },

      create: async (input: RecipeImportInput): Promise<Recipe> => {
        requireSession();
        const parsed = RecipeImportInputSchema.safeParse(input);
        if (!parsed.success) {
          throw new ApiRequestError(
            'validation_failed',
            parsed.error.issues[0]?.message ?? '请检查填写的内容',
            422,
          );
        }
        if (!isKnownLicense(parsed.data.license)) {
          throw new ApiRequestError(
            'validation_failed',
            `授权标识「${parsed.data.license}」无法确认，已拒绝保存`,
            422,
          );
        }
        const recipe = buildRecipe(parsed.data);
        state.recipes = [...state.recipes, recipe];
        return recipe;
      },

      import: async (input: RecipeImportRequest): Promise<RecipeImportResult> => {
        requireSession();
        const items: unknown[] = Array.isArray(input)
          ? input
          : 'recipes' in input
            ? input.recipes
            : [input];

        const failures: RecipeImportFailure[] = [];
        const created: Recipe[] = [];
        items.forEach((item, index) => {
          const parsed = RecipeImportInputSchema.safeParse(item);
          if (!parsed.success) {
            failures.push({
              index,
              reason: parsed.error.issues[0]?.message ?? '菜谱格式不正确',
            });
            return;
          }
          // 授权未知不得落库（父 design.md §4.2）。逐条拒绝，不整批失败。
          if (!isKnownLicense(parsed.data.license)) {
            failures.push({
              index,
              reason: `授权标识「${parsed.data.license}」无法确认，已拒绝导入`,
            });
            return;
          }
          created.push(buildRecipe(parsed.data));
        });

        state.recipes = [...state.recipes, ...created];
        return { imported: created.length, failures };
      },

      recommend: async (input: RecommendInput) => {
        requireSession();
        const selected = new Set(input.ingredientIds);
        const build = (recipe: Recipe): Recommendation => {
          // 工具行与基础调味品展示但不参与匹配判定（design.md §3.3 / §6.3）。
          const matchable = recipe.ingredients.filter(
            (ing) => !isIgnorableIngredient(ing.rawText),
          );
          const mapped = matchable.filter((ing) => ing.ingredientId !== null);
          const matches = mapped.map((ing) => matchFor(ing.ingredientId as string));
          const hitIds = new Set(mapped.map((ing) => ing.ingredientId));
          // 未匹配词表的原料没有 ingredientId，`matches` 表达不了，
          // 但必须计入缺失，否则它在卡片上完全不可见。
          const unmappedNames = matchable
            .filter((ing) => ing.ingredientId === null)
            .map((ing) => ingredientLabel(ing.rawText));

          if (input.mode === 'manual') {
            // 手动多选：full = 菜谱包含全部所选主食材。
            const missingSelected = [...selected]
              .filter((id) => !hitIds.has(id))
              .map(ingredientName);
            return {
              recipe,
              matches,
              missingIngredientNames: [...missingSelected, ...unmappedNames],
              matchKind: missingSelected.length === 0 ? 'full' : 'partial',
              recentlyCooked: recentlyCookedFor(recipe.id),
            };
          }
          // 临期模式：full = 菜谱需要的食材全部有库存。
          const missingIngredientNames = [
            ...matches.filter((match) => !match.hasStock).map((match) => match.name),
            ...unmappedNames,
          ];
          return {
            recipe,
            matches,
            missingIngredientNames,
            matchKind: missingIngredientNames.length === 0 ? 'full' : 'partial',
            recentlyCooked: recentlyCookedFor(recipe.id),
          };
        };

        const results = state.recipes.map((recipe) => build(recipe));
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
