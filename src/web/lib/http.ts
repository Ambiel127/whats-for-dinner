import { z } from 'zod';
import {
  ApiErrorSchema,
  ConsumptionEventSchema,
  ConsumptionHistoryResponseSchema,
  HealthResponseSchema,
  IngredientSchema,
  InventoryItemSchema,
  InventoryListResponseSchema,
  RecipeImportResultSchema,
  RecipeSchema,
  RecommendResponseSchema,
  SessionResponseSchema,
} from '../../shared/schemas';
import { ApiRequestError, notifyUnauthorized, type ApiClient } from './client';

/**
 * 同源 JSON 实现。
 *
 * 两条硬性规则：
 * 1. **每个响应都过一遍 Zod schema。** 后端改字段名时要在这一层大声失败，
 *    而不是在组件深处渲染出 `undefined`。
 * 2. 请求一律 `credentials: 'same-origin'`，与会话 cookie 的行为一致。
 *
 * 响应结构解析在 `schema` 里声明，`RecommendResult` 这种把列表和
 * 「是否部分匹配」包在一起的外形在这里组装，屏幕拿到的仍是 DTO。
 */

const InventoryItemListSchema = z.array(InventoryItemSchema);

async function fetchPayload(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; payload: unknown }> {
  // 仅当 body 是 JSON 字符串时才声明 content-type；FormData 需要浏览器
  // 自己带 multipart 边界。
  const headers =
    typeof init?.body === 'string' ? { 'content-type': 'application/json' } : undefined;

  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      ...(headers === undefined ? {} : { headers }),
    });
  } catch {
    // 网络层失败：不是后端的错误信封，给一句可行动的话。
    throw new ApiRequestError('network_error', '网络连接失败，请检查网络后重试', 0);
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text !== '') {
    try {
      payload = JSON.parse(text);
    } catch {
      // 反向代理返回 HTML 错误页等非 JSON 内容时，不要把原始 SyntaxError
      // 暴露给用户；给一句可行动的话。
      throw new ApiRequestError(
        'internal',
        '服务器返回了无法解析的内容，请稍后重试',
        response.status,
      );
    }
  }

  if (!response.ok) {
    // 401 统一信号：会话层据此切回登录页。
    if (response.status === 401) notifyUnauthorized();

    const parsed = ApiErrorSchema.safeParse(payload);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiRequestError(code, message, response.status, details);
    }
    throw new ApiRequestError('internal', '服务器出错了，请稍后重试', response.status);
  }

  return { status: response.status, payload };
}

async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const { status, payload } = await fetchPayload(path, init);
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    // 服务器返回了不符合契约的数据，这是 bug，不把细节暴露给用户。
    throw new ApiRequestError('internal', '服务器返回的数据格式不正确', status);
  }
  return parsed.data;
}

/** 无响应体的请求（DELETE 返回 204）：只关心成功/失败，不解析 body。 */
async function requestVoid(path: string, init?: RequestInit): Promise<void> {
  await fetchPayload(path, init);
}

export const httpApi = {
  auth: {
    login: (input) =>
      request('/api/auth/login', SessionResponseSchema, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    logout: () => request('/api/auth/logout', SessionResponseSchema, { method: 'POST' }),
    session: () => request('/api/auth/session', SessionResponseSchema),
  },

  ingredients: {
    list: () => request('/api/ingredients', z.array(IngredientSchema)),
    create: (input) =>
      request('/api/ingredients', IngredientSchema, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    update: (id, input) =>
      request(`/api/ingredients/${encodeURIComponent(id)}`, IngredientSchema, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    remove: (id) => requestVoid(`/api/ingredients/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },

  inventory: {
    list: async () => {
      const body = await request('/api/inventory', InventoryListResponseSchema);
      return InventoryItemListSchema.parse(body.items);
    },
    create: (input) =>
      request('/api/inventory', InventoryItemSchema, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    update: (id, input) =>
      request(`/api/inventory/${encodeURIComponent(id)}`, InventoryItemSchema, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    remove: (id) => requestVoid(`/api/inventory/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },

  recipe: {
    list: () => request('/api/recipes', z.array(RecipeSchema)),

    get: (id) => request(`/api/recipes/${encodeURIComponent(id)}`, RecipeSchema),

    create: (input) =>
      request('/api/recipes', RecipeSchema, {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    import: (input) =>
      request('/api/recipes/import', RecipeImportResultSchema, {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    recommend: async (input) => {
      // `ingredientIds` 在 URL 里是重复参数，与服务端 `RecommendQuerySchema`
      // 的归一化对应；空数组时一个参数都不带。
      const params = new URLSearchParams({ mode: input.mode });
      for (const id of input.ingredientIds) params.append('ingredientIds', id);
      return request(`/api/recommend?${params.toString()}`, RecommendResponseSchema);
    },
  },

  consumption: {
    confirm: (input) =>
      request('/api/consumption', ConsumptionEventSchema, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    undo: (eventId) =>
      request(`/api/consumption/${encodeURIComponent(eventId)}/undo`, ConsumptionEventSchema, {
        method: 'POST',
      }),
    history: async () => {
      const body = await request('/api/consumption/history', ConsumptionHistoryResponseSchema);
      return body.events;
    },
  },

  ocr: {
    recognize: async (_file: File) => {
      // M5 才接入 OCR 供应方。现在诚实报错，而不是发一个注定失败的请求。
      throw new ApiRequestError(
        'not_implemented',
        '拍照识别尚未开放，请手动填写。',
        501,
      );
    },
  },

  system: {
    health: () => request('/api/health', HealthResponseSchema),
  },
} satisfies ApiClient;
