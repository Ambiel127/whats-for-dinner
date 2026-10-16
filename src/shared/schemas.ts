import { z } from 'zod';

/**
 * 前后端唯一共享的 DTO 契约（Zod schema）。
 *
 * 规则（`design.md` §2.1、`.trellis/spec/frontend/type-safety.md`）：
 * - 每个跨网络传输的结构在这里只声明一次，类型一律用 `z.infer` 派生，
 *   禁止再手写一份 `interface`。
 * - 该文件是冻结契约：后端可后实现，前端不受影响。
 */

// ---------- 基础类型 ----------

/** 日历日期，永远 `YYYY-MM-DD`，不做时区转换。 */
export const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: '日期格式必须为 YYYY-MM-DD' });

/** 库存单位由用户自定义，如 "个" "盒" "500g"。 */
export const UnitSchema = z.string().min(1).max(16);

/** 完整 ISO 8601 UTC 时间戳，形如 `2026-10-14T08:00:00.000Z`。 */
export const IsoTimestamp = z.iso.datetime();

/** 路径参数 `:id`。两个模块（库存、常用食材）共用同一个形状。 */
export const IdParamSchema = z.object({ id: z.string().min(1) });
export type IdParam = z.infer<typeof IdParamSchema>;

// ---------- 错误信封 ----------

export const ApiErrorCodeSchema = z.enum([
  'unauthorized',
  'not_found',
  'validation_failed',
  'conflict',
  'provider_unavailable',
  'rate_limited',
  'internal',
]);

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string(), // 面向用户，已是 zh-CN
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// ---------- 鉴权 ----------

export const LoginInputSchema = z.object({
  username: z.string().min(1, { error: '请输入用户名' }).max(128),
  password: z.string().min(1, { error: '请输入密码' }).max(512),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const SessionStatusSchema = z.enum(['authenticated', 'anonymous']);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const SessionResponseSchema = z.object({
  status: SessionStatusSchema,
  username: z.string().nullable(),
  /** 会话空闲过期时间点；前端只用于展示，不参与续期判断。 */
  expiresAt: IsoTimestamp.nullable(),
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

// ---------- 健康检查 ----------

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  /** 已应用的最高迁移版本号。 */
  migrationVersion: z.number().int().nonnegative(),
  uptimeSeconds: z.number().nonnegative(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

// ---------- 库存 ----------

export const IngredientSchema = z.object({
  id: z.string(),
  name: z.string(),
  defaultUnit: UnitSchema,
});
export type Ingredient = z.infer<typeof IngredientSchema>;

export const InventoryItemSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  ingredientId: z.string().nullable(), // null = 尚未映射到规范化食材
  quantity: z.number().nonnegative(), // 近似值，单位见 unit
  unit: UnitSchema,
  productionDate: IsoDate.nullable(), // 可选，非必填
  expiryDate: IsoDate.nullable(), // 可空；空值不参与临期排序
  createdAt: IsoTimestamp,
  updatedAt: IsoTimestamp,
});
export type InventoryItem = z.infer<typeof InventoryItemSchema>;

export const InventoryListResponseSchema = z.object({
  items: z.array(InventoryItemSchema),
});
export type InventoryListResponse = z.infer<typeof InventoryListResponseSchema>;

export const InventoryCreateInputSchema = z.object({
  displayName: z
    .string()
    .min(1, { error: '请输入商品名称' })
    .max(120, { error: '商品名称过长' }),
  ingredientId: z.string().nullable().optional(),
  quantity: z
    .number({ error: '数量必须是数字' })
    .positive({ error: '数量必须大于 0' })
    .max(1_000_000),
  unit: UnitSchema,
  productionDate: IsoDate.nullable().optional(),
  expiryDate: IsoDate.nullable().optional(),
});
export type InventoryCreateInput = z.infer<typeof InventoryCreateInputSchema>;

/**
 * 手动更正库存：纯 UPDATE，不产生任何事件（`design.md` §4.1 不变量 1）。
 * 与创建不同，`quantity` 允许为 0——归零是合法操作（归零后从当前列表隐藏）。
 * 所有字段可选，但至少提供一项，否则是一次空操作。
 */
export const InventoryUpdateInputSchema = z
  .object({
    displayName: z
      .string()
      .min(1, { error: '请输入商品名称' })
      .max(120, { error: '商品名称过长' })
      .optional(),
    quantity: z
      .number({ error: '数量必须是数字' })
      .nonnegative({ error: '数量不能小于 0' })
      .max(1_000_000)
      .optional(),
    unit: UnitSchema.optional(),
    // null 表示清除到期日；undefined 表示本次不改动。
    expiryDate: IsoDate.nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    error: '至少需要修改一项',
  });
export type InventoryUpdateInput = z.infer<typeof InventoryUpdateInputSchema>;

// ---------- 常用食材 ----------
// 「常用食材」是一份会自动长大的记忆：库存录入时自动创建，用户可事后改名/
// 改默认单位/合并。它不是需要维护的分类目录（本任务 `prd.md`）。

export const IngredientCreateInputSchema = z.object({
  name: z
    .string()
    .min(1, { error: '请输入食材名称' })
    .max(120, { error: '食材名称过长' }),
  defaultUnit: UnitSchema,
});
export type IngredientCreateInput = z.infer<typeof IngredientCreateInputSchema>;

export const IngredientUpdateInputSchema = z
  .object({
    name: z
      .string()
      .min(1, { error: '请输入食材名称' })
      .max(120, { error: '食材名称过长' })
      .optional(),
    defaultUnit: UnitSchema.optional(),
  })
  .refine((value) => value.name !== undefined || value.defaultUnit !== undefined, {
    error: '至少需要修改一项',
  });
export type IngredientUpdateInput = z.infer<typeof IngredientUpdateInputSchema>;

// ---------- 菜谱 ----------

export const RecipeSourceSchema = z.object({
  provider: z.string(), // 'local' | 'juhe' | 'spoonacular' | ...
  sourceId: z.string(),
  title: z.string(),
  url: z.url(),
  attributionText: z.string(), // 必须原样展示的署名文案
  license: z.string(), // 该条记录的授权标识；未知则不得持久化
});
export type RecipeSource = z.infer<typeof RecipeSourceSchema>;

export const RecipeIngredientSchema = z.object({
  rawText: z.string(), // 来源原文，用于「不同单位只作参考」的展示
  ingredientId: z.string().nullable(), // 规范化映射，null = 未匹配
  sourceQuantity: z.number().nullable(),
  sourceUnit: UnitSchema.nullable(), // 可能与库存单位不同——不自动换算
});
export type RecipeIngredient = z.infer<typeof RecipeIngredientSchema>;

export const RecipeStepSchema = z.object({
  index: z.number().int().positive(),
  text: z.string(),
});
export type RecipeStep = z.infer<typeof RecipeStepSchema>;

export const RecipeSchema = z.object({
  id: z.string(),
  source: RecipeSourceSchema,
  imageUrl: z.url().nullable(),
  ingredients: z.array(RecipeIngredientSchema),
  steps: z.array(RecipeStepSchema),
});
export type Recipe = z.infer<typeof RecipeSchema>;

// ---------- 推荐 ----------

export const RecommendInputSchema = z.object({
  mode: z.enum(['expiring', 'manual']),
  ingredientIds: z.array(z.string()).default([]),
});
export type RecommendInput = z.infer<typeof RecommendInputSchema>;

export const IngredientMatchSchema = z.object({
  ingredientId: z.string(),
  name: z.string(),
  inventoryItemIds: z.array(z.string()), // 命中的具体库存件（不合并数量）
  hasStock: z.boolean(),
  expiringInDays: z.number().int().nullable(), // 仅用于排序；不是安全判断
  isExpired: z.boolean(), // 过期不隐藏、不排除
});
export type IngredientMatch = z.infer<typeof IngredientMatchSchema>;

export const RecentlyCookedSchema = z
  .object({ expiresAt: IsoTimestamp }) // 固定 14 天
  .nullable();
export type RecentlyCooked = z.infer<typeof RecentlyCookedSchema>;

export const RecommendationSchema = z.object({
  recipe: RecipeSchema,
  matches: z.array(IngredientMatchSchema),
  missingIngredientNames: z.array(z.string()),
  matchKind: z.enum(['full', 'partial']), // 手动多选时 full 优先展示
  recentlyCooked: RecentlyCookedSchema,
});
export type Recommendation = z.infer<typeof RecommendationSchema>;

// ---------- 扣减 / 撤销 ----------

export const ConsumptionItemSchema = z.object({
  inventoryItemId: z.string(),
  quantity: z.number().positive(), // 正数；事件方向由事件本身表达
  unit: UnitSchema,
});
export type ConsumptionItem = z.infer<typeof ConsumptionItemSchema>;

/**
 * 一次扣减确认的输入。`items` 是用户核对/调整后的最终用量；
 * 显式触发才提交，看菜谱本身不产生任何扣减。
 */
export const ConsumptionInputSchema = z.object({
  recipeId: z.string().nullable(),
  recipeSource: z.string().nullable(),
  recipeTitle: z.string().nullable(),
  items: z.array(ConsumptionItemSchema).min(1, { error: '至少需要一项物料' }),
});
export type ConsumptionInput = z.infer<typeof ConsumptionInputSchema>;

export const ConsumptionEventSchema = z.object({
  id: z.string(),
  recipeId: z.string().nullable(),
  /** 事件发生时的菜谱标题快照；服务端记录，历史展示不依赖菜谱仍在库。 */
  recipeTitle: z.string().nullable(),
  status: z.enum(['applied', 'undone']),
  items: z.array(ConsumptionItemSchema),
  reversesEventId: z.string().nullable(), // 撤销事件指向被撤销的扣减
  occurredAt: IsoTimestamp,
});
export type ConsumptionEvent = z.infer<typeof ConsumptionEventSchema>;

export const ConsumptionHistoryResponseSchema = z.object({
  events: z.array(ConsumptionEventSchema),
});
export type ConsumptionHistoryResponse = z.infer<
  typeof ConsumptionHistoryResponseSchema
>;

// ---------- OCR 候选字段 ----------
// 每个字段都可空：不确定就留空，绝不猜测。仅用于核对页展示，不落库。

export const OcrCandidatesSchema = z.object({
  productName: z.string().nullable(),
  productionDate: IsoDate.nullable(),
  expiryDate: IsoDate.nullable(),
  shelfLifeText: z.string().nullable(), // "保质期12个月" 是时长，不是日期
  rawText: z.string(), // 仅用于核对页展示，不落库
});
export type OcrCandidates = z.infer<typeof OcrCandidatesSchema>;
