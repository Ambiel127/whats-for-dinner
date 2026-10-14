import type {
  InventoryCreateInput,
  InventoryItem,
  OcrCandidates,
  Recipe,
  Recommendation,
  SessionResponse,
} from '../../shared/types.js';
import { ApiRequestError, type ApiClient } from './client.js';
import { seedInventory, seedRecipes } from './fixtures.js';

/**
 * 原型阶段的内存实现。屏幕只依赖 `ApiClient` 接口，因此这里的数据形状
 * 与 `http.ts` 完全一致，切换实现不需要改任何屏幕。
 *
 * 原型数据只活在内存里，刷新即重置——这是有意的：mock 不是数据源。
 */

const DEFAULT_USERNAME = 'admin';
const DEFAULT_PASSWORD = 'dev-password';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type MockState = {
  items: InventoryItem[];
  recipes: Recipe[];
  session: { username: string; expiresAt: string } | null;
  history: never[];
};

function createState(): MockState {
  return {
    items: seedInventory(),
    recipes: seedRecipes(),
    session: null,
    history: [],
  };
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

  const api = {
    auth: {
      login: async (input: { username: string; password: string }) => {
        if (input.username !== DEFAULT_USERNAME || input.password !== DEFAULT_PASSWORD) {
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

    inventory: {
      list: async (): Promise<InventoryItem[]> => {
        requireSession();
        // 与后端同一规则：隐藏数量为 0 的行；无到期日的排最后。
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
        const item: InventoryItem = {
          id: `inv-${Math.random().toString(36).slice(2, 10)}`,
          displayName: input.displayName,
          ingredientId: input.ingredientId ?? null,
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
        if (!recipe) throw new ApiRequestError('not_found', '找不到这条记录', 404);
        return recipe;
      },
      recommend: async (input: { mode: string; ingredientIds: string[] }) => {
        requireSession();
        // 原型阶段只返回 fixture 里的菜谱，不做真实匹配打分。
        const results: Recommendation[] = state.recipes.map((recipe) => ({
          recipe,
          matches: recipe.ingredients
            .filter((ing) => ing.ingredientId !== null)
            .map((ing) => ({
              ingredientId: ing.ingredientId as string,
              name: ing.rawText,
              inventoryItemIds: state.items
                .filter((item) => item.ingredientId === ing.ingredientId)
                .map((item) => item.id),
              hasStock: state.items.some(
                (item) => item.ingredientId === ing.ingredientId && item.quantity > 0,
              ),
              expiringInDays: null,
              isExpired: false,
            })),
          missingIngredientNames: [],
          matchKind: 'full' as const,
          recentlyCooked: null,
        }));
        void input;
        return { results, partial: false };
      },
    },

    consumption: {
      confirm: async () => {
        requireSession();
        throw new ApiRequestError('not_implemented', '扣减功能将在 M4 开放', 501);
      },
      undo: async () => {
        requireSession();
        throw new ApiRequestError('not_implemented', '扣减功能将在 M4 开放', 501);
      },
      history: async () => {
        requireSession();
        return [];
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
