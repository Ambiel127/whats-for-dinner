import type {
  ConsumptionEvent,
  ConsumptionInput,
  HealthResponse,
  Ingredient,
  InventoryCreateInput,
  InventoryItem,
  OcrCandidates,
  Recipe,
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
  session(): Promise<SessionResponse>;
}

export interface IngredientApi {
  /** 规范化食材目录：推荐页的手动多选选项来自这里（含库存外食材）。 */
  list(): Promise<Ingredient[]>;
}

export interface InventoryApi {
  list(): Promise<InventoryItem[]>;
  create(input: InventoryCreateInput): Promise<InventoryItem>;
}

export interface RecipeApi {
  get(id: string): Promise<Recipe>;
  recommend(input: RecommendInput): Promise<RecommendResult>;
}

export interface ConsumptionApi {
  confirm(input: ConsumptionInput): Promise<ConsumptionEvent>;
  undo(eventId: string): Promise<ConsumptionEvent>;
  history(): Promise<ConsumptionEvent[]>;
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

/** 会话失效信号：任何请求返回 401 时通知会话层。 */
type UnauthorizedListener = () => void;
let unauthorizedListener: UnauthorizedListener | null = null;

export function setUnauthorizedListener(listener: UnauthorizedListener | null): void {
  unauthorizedListener = listener;
}

export function notifyUnauthorized(): void {
  unauthorizedListener?.();
}
