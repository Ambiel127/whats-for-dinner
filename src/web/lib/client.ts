import { onlineManager } from '@tanstack/react-query';
import type {
  ConsumptionEvent,
  ConsumptionInput,
  HealthResponse,
  Ingredient,
  IngredientCreateInput,
  IngredientUpdateInput,
  InventoryCreateInput,
  InventoryItem,
  InventoryUpdateInput,
  OcrCandidates,
  Recipe,
  RecipeImportInput,
  RecipeImportRequest,
  RecipeImportResult,
  RecommendInput,
  Recommendation,
  SessionResponse,
} from '../../shared/types';

/**
 * 数据访问契约。`mock.ts` 与 `http.ts` 都必须 `satisfies ApiClient`，
 * 因此漏掉一个方法是编译错误，而不是上线后才发现 404。
 *
 * 屏幕不关心数据来自 mock 还是网络：切换只发生在 `api/index.ts`。
 */

export type RecommendResult = {
  results: Recommendation[];
  /** 完整匹配不足时才有部分匹配结果；数组顺序即展示顺序。 */
  partial: boolean;
};

export interface AuthApi {
  login(input: { username: string; password: string }): Promise<SessionResponse>;
  logout(): Promise<SessionResponse>;
  session(signal?: AbortSignal): Promise<SessionResponse>;
}

export interface IngredientApi {
  /** 规范化食材目录：推荐页的手动多选选项来自这里（含库存外食材）。 */
  list(signal?: AbortSignal): Promise<Ingredient[]>;
  create(input: IngredientCreateInput): Promise<Ingredient>;
  update(id: string, input: IngredientUpdateInput): Promise<Ingredient>;
  /** 删除食材：已关联的库存商品 `ingredientId` 置空，不级联删除库存。 */
  remove(id: string): Promise<void>;
}

export interface InventoryApi {
  list(signal?: AbortSignal): Promise<InventoryItem[]>;
  create(input: InventoryCreateInput): Promise<InventoryItem>;
  /** 手动更正：纯覆盖当前值，不产生任何事件（`design.md` §4.1 不变量 1）。 */
  update(id: string, input: InventoryUpdateInput): Promise<InventoryItem>;
  /** 删除误录商品；有扣减/撤销历史时服务端返回 409。 */
  remove(id: string): Promise<void>;
}

export interface RecipeApi {
  /** 全部菜谱。来源无关：屏幕不关心是内置种子还是手动新增。 */
  list(signal?: AbortSignal): Promise<Recipe[]>;
  get(id: string, signal?: AbortSignal): Promise<Recipe>;
  /** 应用内手动新增一条菜谱。 */
  create(input: RecipeImportInput): Promise<Recipe>;
  /**
   * JSON 导入。接受单条、裸数组、或 `{ recipes: [...] }`；
   * 逐条校验并汇总失败原因，而不是整批拒绝。
   */
  import(input: RecipeImportRequest): Promise<RecipeImportResult>;
  recommend(input: RecommendInput, signal?: AbortSignal): Promise<RecommendResult>;
}

export interface ConsumptionApi {
  confirm(input: ConsumptionInput): Promise<ConsumptionEvent>;
  undo(eventId: string): Promise<ConsumptionEvent>;
  history(signal?: AbortSignal): Promise<ConsumptionEvent[]>;
}

export interface OcrApi {
  /** M5 才接入供应方；M0 只固定接口形状。 */
  recognize(file: File): Promise<OcrCandidates>;
}

export interface SystemApi {
  health(): Promise<HealthResponse>;
}

export type ApiClient = {
  auth: AuthApi;
  ingredients: IngredientApi;
  inventory: InventoryApi;
  recipe: RecipeApi;
  consumption: ConsumptionApi;
  ocr: OcrApi;
  system: SystemApi;
};

/** 统一的 API 错误。`code` 供界面分支，`message` 已是可直接展示的 zh-CN。 */
export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** 界面展示用：任何错误都转成一句可行动的中文。 */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return '出错了，请稍后重试';
}

/** 会话代际让无法取消的旧读/写响应不能影响新会话。 */
let sessionGeneration = 0;

export function getSessionGeneration(): number {
  return sessionGeneration;
}

export function advanceSessionGeneration(): number {
  sessionGeneration += 1;
  return sessionGeneration;
}

export function isCurrentSessionGeneration(generation: number): boolean {
  return generation === sessionGeneration;
}

export class StaleSessionRequestError extends Error {
  constructor() {
    super('请求所属的登录状态已变化，请重新操作');
    this.name = 'StaleSessionRequestError';
  }
}

async function guardRequest<T>(request: () => Promise<T>, notify401 = true): Promise<T> {
  const generation = getSessionGeneration();
  if (!onlineManager.isOnline()) {
    throw new ApiRequestError('network_error', '网络连接失败，请检查网络后重试', 0);
  }
  try {
    // Invoke synchronously so fetch captures the same generation as this guard.
    // Deferring `request` to a microtask could let logout advance the generation
    // first, making a stale request appear to belong to the new session.
    const value = await request();
    if (!isCurrentSessionGeneration(generation)) throw new StaleSessionRequestError();
    return value;
  } catch (error: unknown) {
    if (notify401 && error instanceof ApiRequestError && error.status === 401) {
      notifyUnauthorized(generation);
    }
    if (!isCurrentSessionGeneration(generation)) throw new StaleSessionRequestError();
    throw error;
  }
}

/**
 * 所有 mock/live API 共享的响应提交屏障。重代际的 Promise 不会作为成功值
 * 返回给 query/mutation，因此 TanStack 回调也无法回填缓存或触发旧导航。
 */
export function guardApiBySessionGeneration(client: ApiClient): ApiClient {
  return {
    auth: {
      login: (input) => guardRequest(() => client.auth.login(input), false),
      logout: () => guardRequest(() => client.auth.logout()),
      session: (signal) => guardRequest(() => client.auth.session(signal)),
    },
    ingredients: {
      list: (signal) => guardRequest(() => client.ingredients.list(signal)),
      create: (input) => guardRequest(() => client.ingredients.create(input)),
      update: (id, input) => guardRequest(() => client.ingredients.update(id, input)),
      remove: (id) => guardRequest(() => client.ingredients.remove(id)),
    },
    inventory: {
      list: (signal) => guardRequest(() => client.inventory.list(signal)),
      create: (input) => guardRequest(() => client.inventory.create(input)),
      update: (id, input) => guardRequest(() => client.inventory.update(id, input)),
      remove: (id) => guardRequest(() => client.inventory.remove(id)),
    },
    recipe: {
      list: (signal) => guardRequest(() => client.recipe.list(signal)),
      get: (id, signal) => guardRequest(() => client.recipe.get(id, signal)),
      create: (input) => guardRequest(() => client.recipe.create(input)),
      import: (input) => guardRequest(() => client.recipe.import(input)),
      recommend: (input, signal) => guardRequest(() => client.recipe.recommend(input, signal)),
    },
    consumption: {
      confirm: (input) => guardRequest(() => client.consumption.confirm(input)),
      undo: (id) => guardRequest(() => client.consumption.undo(id)),
      history: (signal) => guardRequest(() => client.consumption.history(signal)),
    },
    ocr: { recognize: (file) => guardRequest(() => client.ocr.recognize(file)) },
    system: { health: () => guardRequest(() => client.system.health()) },
  } satisfies ApiClient;
}

/** 会话失效信号只影响发出 401 时仍然有效的请求代际。 */
type UnauthorizedListener = (requestGeneration: number) => void;
let unauthorizedListener: UnauthorizedListener | null = null;

export function setUnauthorizedListener(listener: UnauthorizedListener | null): void {
  unauthorizedListener = listener;
}

export function notifyUnauthorized(requestGeneration: number): void {
  if (isCurrentSessionGeneration(requestGeneration)) unauthorizedListener?.(requestGeneration);
}
