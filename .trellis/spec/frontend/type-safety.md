# Type Safety

> TypeScript conventions and the DTO contract for this project.

---

## Overview

**One declaration per shape.** Every DTO that crosses the network is declared
exactly once in `src/shared/schemas.ts` as a Zod schema. Types are derived, not
written:

```ts
// src/shared/schemas.ts
export const InventoryItemSchema = z.object({ /* ... */ });
export type InventoryItem = z.infer<typeof InventoryItemSchema>;
```

```ts
// src/shared/types.ts
export type * from './schemas';   // or explicit re-exports
```

If you find yourself writing the same fields twice — once as a Zod schema and
once as an `interface` — delete the interface. Two declarations of one shape is
the single most common source of frontend/backend drift in this codebase.

The DTO contract is frozen **before** backend work starts. The whole point of
the mock-first workflow (`design.md` §2.1) is that `api/mock.ts` and `api/http.ts`
satisfy the same interface, so the backend can land later without touching a
single screen.

---

## Type Organization

| Location | Holds | Importable from |
|---|---|---|
| `src/shared/schemas.ts` | Zod schemas + inferred types for every DTO | both `web/` and `server/` |
| `src/web/api/client.ts` | `interface XxxApi` — the data-access contracts | `web/` only |
| `src/web/api/index.ts` | `const api` — the selected implementation | screens and hooks |
| Component files | Props interfaces, local view models | the file itself |
| `hooks/use-*.ts` | Hook return types (usually inferred, not written) | consumers |

Rule of thumb: if both the frontend and the backend need to agree on it, it
lives in `src/shared/`.

---

## Dates Are Date-Only Strings

Expiry dates are calendar dates, not instants. A timezone conversion must never
be able to move "expires 2026-10-03" to 2026-10-02.

```ts
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type IsoDate = z.infer<typeof IsoDate>;
```

- Wire format is always `YYYY-MM-DD`.
- Timestamps (event `occurredAt`, `createdAt`) use full ISO 8601 UTC with `Z`.
- Never send a `Date` object over the wire, and never `new Date(isoDate)` a
  calendar date for comparison — compare the strings, or use UTC-midnight
  arithmetic explicitly.

---

## The DTO Contract

This is the canonical shape of `src/shared/schemas.ts`. Extend it by adding
fields in one place; do not fork it per-layer.

```ts
// ---------- Error envelope ----------
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.enum([
      'unauthorized', 'not_found', 'validation_failed',
      'provider_unavailable', 'rate_limited', 'internal',
    ]),
    message: z.string(),          // user-facing, already localized (zh-CN)
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// ---------- Inventory ----------
export const UnitSchema = z.string().min(1).max(16);   // 用户自定义，如 "个" "盒" "500g"

export const IngredientSchema = z.object({
  id: z.string(),
  name: z.string(),
  defaultUnit: UnitSchema,
});

export const InventoryItemSchema = z.object({
  id: z.string(),
  displayName: z.string(),                 // 用户看到的那一行商品名
  ingredientId: z.string().nullable(),     // null = 尚未映射到规范化食材
  quantity: z.number().nonnegative(),      // 近似值；单位见 unit
  unit: UnitSchema,
  productionDate: IsoDate.nullable(),      // 可选，非必填
  expiryDate: IsoDate.nullable(),          // 可空；空值参与推荐但不参与临期排序
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

// ---------- Recipes ----------
export const RecipeSourceSchema = z.object({
  provider: z.string(),        // 'howtocook' | 'manual' | 'juhe' | ...
  sourceId: z.string(),
  title: z.string(),
  url: z.string().url().nullable(), // 可空：手动新增的菜谱没有外部来源链接
  attributionText: z.string(), // 必须原样展示的署名文案
  license: z.string(),         // 该条记录的授权标识；未知则不得持久化
});

export const RecipeIngredientSchema = z.object({
  rawText: z.string(),                     // 来源原文，用于「不同单位只作参考」的展示
  ingredientId: z.string().nullable(),     // 规范化映射，null = 未匹配
  sourceQuantity: z.number().nullable(),
  sourceUnit: UnitSchema.nullable(),       // 可能与库存单位不同——不做自动换算
});

export const RecipeStepSchema = z.object({
  index: z.number().int().positive(),
  text: z.string(),
});

export const RecipeSchema = z.object({
  id: z.string(),
  source: RecipeSourceSchema,
  imageUrl: z.string().url().nullable(),
  ingredients: z.array(RecipeIngredientSchema),
  steps: z.array(RecipeStepSchema),
});

// ---------- Recommendation ----------
export const IngredientMatchSchema = z.object({
  ingredientId: z.string(),
  name: z.string(),
  inventoryItemIds: z.array(z.string()),   // 命中的具体库存件（不合并数量）
  hasStock: z.boolean(),
  expiringInDays: z.number().int().nullable(),  // 仅用于排序；不是安全判断
  isExpired: z.boolean(),                       // 过期不隐藏、不排除
});

export const RecentlyCookedSchema = z
  .object({ expiresAt: z.string().datetime() })  // 固定 14 天
  .nullable();

export const RecommendationSchema = z.object({
  recipe: RecipeSchema,
  matches: z.array(IngredientMatchSchema),
  missingIngredientNames: z.array(z.string()),
  matchKind: z.enum(['full', 'partial']),   // 手动多选时 full 优先展示
  recentlyCooked: RecentlyCookedSchema,
});
export type Recommendation = z.infer<typeof RecommendationSchema>;

// ---------- Consumption ----------
export const ConsumptionItemSchema = z.object({
  inventoryItemId: z.string(),
  quantity: z.number().positive(),   // 减为负；撤销时加回
  unit: UnitSchema,
});

export const ConsumptionEventSchema = z.object({
  id: z.string(),
  recipeId: z.string(),
  status: z.enum(['applied', 'undone']),
  items: z.array(ConsumptionItemSchema),
  reversesEventId: z.string().nullable(),   // 撤销事件指向被撤销的扣减
  occurredAt: z.string().datetime(),
});

// ---------- OCR ----------
export const OcrCandidatesSchema = z.object({
  productName: z.string().nullable(),        // 不确定就 null，绝不猜
  productionDate: IsoDate.nullable(),
  expiryDate: IsoDate.nullable(),
  shelfLifeText: z.string().nullable(),      // "保质期12个月" 是时长，不是日期
  rawText: z.string(),                       // 仅用于核对页展示，不落库
});
export type OcrCandidates = z.infer<typeof OcrCandidatesSchema>;
```

---

## Validation

- **Parse once at the boundary.** The server parses every request body; the
  client parses every response. Nothing downstream of the parse call sees
  `unknown`.
- **Never trust a response shape.** `http.ts` runs responses through the Zod
  schema so a backend field rename fails loudly at the API layer instead of
  rendering `undefined` deep in a component.
- **Parse, don't cast.** `.parse()` on the boundary; downstream code receives
  the typed value.
- Schema failures are a bug signal, not a user error: log the `code`, never the
  payload (payloads may contain OCR text or credentials).

```ts
// src/web/api/http.ts
async function get<T extends z.ZodTypeAny>(path: string, schema: T): Promise<z.infer<T>> {
  const res = await fetch(path, { credentials: 'same-origin' });
  const body: unknown = await res.json();
  if (!res.ok) throw toApiError(body);
  return schema.parse(body);
}
```

---

## The Mock/Live Boundary

```ts
// src/web/api/index.ts
import { httpApi } from './http';
import { mockApi } from './mock';

const mode = import.meta.env.VITE_API_MODE ?? 'mock';
export const api = mode === 'live' ? httpApi : mockApi;
```

- `mockApi` and `httpApi` both declare `satisfies ApiClient`, where `ApiClient`
  is the union of the `*Api` interfaces in `client.ts`. A missing method is a
  compile error, not a runtime 404.
- `mock.ts` may import `fixtures.ts`. Nothing else may import `fixtures.ts` —
  it must be tree-shaken out of a live build.
- Screens never branch on the mode. If a screen behaves differently in mock
  vs. live, that difference belongs in the implementation of the interface.

---

## Forbidden Patterns

| Forbidden | Why | Do this instead |
|---|---|---|
| `any` | Silently disables every downstream check | `unknown` + a Zod schema or a type guard |
| `as SomeType` on a network payload | The cast is a lie the compiler cannot verify | `Schema.parse(payload)` |
| `as unknown as X` | Encodes a shape nobody validated | Fix the schema |
| Non-null assertion `x!` on API data | Turns a missing field into a runtime crash | Model it as `nullable()` and handle it |
| Hand-written `interface` duplicating a schema | Guarantees eventual drift | `z.infer<typeof Schema>` |
| `enum` (TS enum) | Emits runtime code; serializes as a number | `z.enum([...])` / union of string literals |
| `Date` in a DTO | Timezone conversion moves calendar dates | `IsoDate` string |
| `JSON.parse(...) as X` | Unchecked cast | `Schema.parse(JSON.parse(...))` |
| Optional fields where `null` means "unknown" | `undefined` disappears through `JSON.stringify` | Use `.nullable()` for "explicitly unknown" |

---

## Common Mistakes

1. **Declaring the DTO in the frontend and again in the backend.** They will
   diverge within two commits. One schema in `src/shared/`.
2. **Reading `import.meta.env.VITE_API_MODE` outside `api/index.ts`.** The
   build mode is a data-layer concern; a screen that checks it will eventually
   ship a mock-only code path to production.
3. **Sorting by expiry with `new Date(a.expiryDate) - new Date(b.expiryDate)`.**
   Two `new Date('2026-10-03')` calls in different zones can order incorrectly
   near midnight. Compare `IsoDate` strings directly — lexicographic order on
   `YYYY-MM-DD` is chronological order.
4. **Treating an OCR candidate as a confirmed fact.** `OcrCandidates` is
   deliberately every-field-nullable. A type that lets `productName` be a
   required `string` invites code that writes unconfirmed data to inventory.

## Scenario: Calendar write validation and legacy reads

### 1. Scope / Trigger
Inventory dates cross form, mock/live, HTTP and SQLite without timezone conversion.

### 2. Signatures
`CalendarDate` refines `IsoDate` in src/shared/schemas.ts. InventoryCreateInputSchema
uses it for optional nullable productionDate/expiryDate; InventoryUpdateInputSchema
uses it for optional nullable expiryDate. Read DTOs still use IsoDate format-only.
No migration/env change.

### 3. Contracts
Writes require real Gregorian days, years1–9999, leap-year rules including century
exceptions. Keep YYYY-MM-DD and legal past/null values. Omitted update field is
unchanged; null clears expiry. Existing invalid but formatted dates stay readable;
never normalize or rewrite historical data silently. The format-only read schema
is deliberate compatibility, not permission to loosen writes.

### 4. Validation & Error Matrix
| Input | Result |
| --- | --- |
| 2026-02-31 / 1900-02-29 / year0000 | 400 validation_failed; no write |
| 2024-02-29 / valid past date | Accepted |
| null | Accepted where nullable |
| Legacy formatted impossible day read | Preserve value; no silent correction |

### 5. Good/Base/Bad Cases
Base: ordinary date unchanged on wire. Good: leap day accepted only in leap year.
Bad: Date construction rolls February31 into March then accepts the wrong day.

### 6. Tests Required
Inventory HTTP create/update tests assert invalid dates leave business rows
unchanged, valid leap/past/null work and legacy dates remain readable. Mock writes
must reject the same invalid inputs. Arithmetic uses explicit UTC or string order,
never local timezone parsing of date-only values.

### 7. Wrong vs Correct
Wrong: reuse regex-only read schema for writes or migrate old dates on read.
Correct: CalendarDate at write boundary, IsoDate compatibility for existing DTOs.
