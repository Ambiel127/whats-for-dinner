# M2 技术方案

> 归属父任务 M2。需求见本任务 `prd.md`；库存与历史的总体契约见父任务 `design.md` §4.1。

## 1. 一句话概括

M2 把库存从「内存原型」变成「真实落库」，并建立**商品名 → 常用食材**这条关联链路——它是 M3 推荐匹配的地基。

## 2. 核心概念：常用食材是什么

**它不是分类目录，是匹配用的锚点。**

```
库存商品「盒马西兰花 300g」  ──关联──▶  常用食材「西兰花」（默认单位：个）
菜谱原料「西兰花 200克」      ──解析──▶  常用食材「西兰花」
                                            ↓
                                     两边对上 → 推荐命中
```

- 用户看到、输入的是 `inventory_items.display_name`（原样保留，包括品牌规格）。
- 系统用来匹配的是 `inventory_items.ingredient_id` → `ingredients.name`。
- 两个字段分开存，是为了让「用户看到的」和「系统用来匹配的」互不污染。包装规格、品牌这些噪声被隔离在 `display_name` 里。

## 3. 匹配阶梯（M2 只实现第 1 级）

服务端唯一实现，确定性、有序、首个命中即停：

| 级别 | 规则 | M2 |
|---|---|---|
| 0 | 归一化：trim、全角转半角、折叠空白 | ✅ |
| 1 | 规范名精确相等 | ✅ |
| 2 | 别名精确相等 | M3 |
| 3 | 双向包含，取最长匹配（「西兰花」⊂「盒马西兰花300g」） | M3 |
| 4 | 未命中 → `ingredient_id = null` | ✅ |

**不做模糊相似度、不做 LLM 判断。** 原因：「白菜」「小白菜」「娃娃菜」是三种不同的菜，任何相似度算法都会把它们混在一起，然后推荐出用户冰箱里没有的菜，而用户完全不知道为什么。静默的错误匹配比「缺少食材」这个诚实的答案糟糕得多。

单用户场景下候选集是几十条，逐条比较是微秒级。

## 4. 两端待遇不同（这是设计的关键约束）

| | 库存侧 | 菜谱侧（M3） |
|---|---|---|
| 谁在输入 | 用户本人，在场 | 外部数据源，无人在场 |
| 能否创建词表条目 | **可以**（用户刚亲手打了这个名字） | **绝对不可以** |
| 原因 | 自动建一条是零成本的记忆 | 换一个 API 就会把用户词表污染一遍 |

父 `prd.md` 要求「更换菜谱数据源不应要求重做库存模型」。这条约束直接推出：**菜谱侧只能往词表里解析（resolve），永远不能创建（create）。** 词表的唯一写入口是用户动作。

### OCR 路径的规则（M5 落地时遵守，M2 先写进代码注释）

OCR 出来的名字（如「伊利纯牛奶 250ml×12」）应原样存为 `display_name`，但**不自动创建词表条目**——未命中就留空 `ingredient_id`。理由：一次批量识别会灌满噪声条目；留空是安全的，M3 匹配不到就是「缺少食材」，一个诚实的答案。

手动录入路径则自动创建。区别在于**用户是否亲手输入了这个名字**。

## 5. 数据层改动

### 迁移

直接修改 `src/server/db/migrations/002_inventory.sql`（项目未上线，dev 库只有测试数据），并重置本地 dev 库。新增：

```sql
CREATE INDEX idx_inventory_ingredient ON inventory_items(ingredient_id);
```

`ingredients` / `ingredient_aliases` / `inventory_items` 三张表 M0 已建好，结构不变。`ingredient_aliases` 在 M2 不读写，留给 M3。

### 单位

`src/shared/units.ts` 新增一份常用单位清单（常量，不入库）：

```ts
export const COMMON_UNITS = ['个', '盒', '瓶', '袋', '包', '罐', '条', '根', '颗', '把', '斤', '克', '毫升', '升'] as const;
```

- 表单用 picker 呈现，同时允许自由输入（`UnitSchema` 仍是 `string`，不收紧为枚举）。
- 不做同义词映射（「只」→「个」）：这类判断需要真实使用数据，现在做是猜。
- 规范化的实际收益是让扣减时同单位能对上（父 `prd.md` 第 42 行）。

## 6. API 契约

### 库存

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/inventory` | 已有。数量 > 0，到期日升序、无到期日最后 |
| POST | `/api/inventory` | 已有，**扩展**：`ingredientId` 缺省时服务端做名称匹配，命中则关联，未命中则自动创建常用食材 |
| PATCH | `/api/inventory/:id` | 新增。改数量/到期日/名称/单位。纯 UPDATE，不写事件 |
| DELETE | `/api/inventory/:id` | 新增。有扣减历史 → 409 `ConflictError` |

### 常用食材

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/ingredients` | **前端已在调用但服务端未注册**，M2 补上 |
| POST | `/api/ingredients` | 新增 |
| PATCH | `/api/ingredients/:id` | 改名 / 改默认单位 |

### 新增 Zod schema（`src/shared/schemas.ts`）

- `InventoryUpdateInputSchema`：全部字段可选，但至少一项；`quantity` 允许 `>= 0`（归零是合法操作，与 create 的 `> 0` 不同）。
- `IngredientCreateInputSchema` / `IngredientUpdateInputSchema`。

## 7. 分层与不变量

依 `.trellis/spec/backend/directory-structure.md`：

- `repository.ts`：唯一接触 SQL 的地方，一查询一函数，返回 camelCase DTO。
- `service.ts`：业务规则与事务边界。
- `routes.ts`：方法、路径、鉴权、解析、委派。不写业务规则。

必须守住的不变量（每条一个测试）：

1. 手动更正 = 纯 `UPDATE`，不写 `consumption_events`，不改写既有事件。
2. 有历史的商品删除被拒（409），无历史的可删。
3. 零数量隐藏但不删除，历史仍可查。
4. 同名商品复用同一条常用食材，不产生重复条目。
5. 删除常用食材时，已关联的库存商品 `ingredient_id` 置空（`ON DELETE SET NULL` 已建好），不级联删除库存。

## 8. 前端改动

| 文件 | 改动 |
|---|---|
| `src/web/lib/client.ts` | `InventoryApi` 加 `update`/`remove`；`IngredientApi` 加 `create`/`update` |
| `src/web/lib/http.ts` | 实现上述方法，响应过 Zod |
| `src/web/lib/mock.ts` | 同样实现（接口是 `satisfies`，漏一个就编译失败） |
| `src/web/hooks/` | 新增 `useUpdateInventory`、`useDeleteInventory`、`useCreateIngredient`、`useUpdateIngredient` |
| `src/web/screens/inventory/InventoryFormScreen.tsx` | 支持编辑模式（预填 + PATCH）；名称输入加已有食材自动补全 |
| `src/web/screens/inventory/InventoryListScreen.tsx` | 列表项可点进编辑；编辑页提供删除入口 |
| `src/web/screens/ingredients/IngredientsScreen.tsx` | 新建：常用食材列表 + 增改 |
| `src/web/routes.ts` | 加 `inventoryEdit` 与 `ingredients` |
| `src/web/screens/profile/ProfileScreen.tsx` | 「常用食材与单位」占位改为真实入口 |

**四态保持**：loading / error / empty / populated，不出现白屏无反馈。

## 9. 主要权衡

| 议题 | 选择 | 代价 |
|---|---|---|
| 自动创建词表 vs 强制选择 | 自动创建 + 事后可改 | 用户可能积累重复条目（如「西兰花」与「西蓝花」）；靠「常用食材」页合并 + M3 别名解决 |
| 精确匹配 vs 模糊匹配 | 精确匹配 | 部分商品 `ingredient_id` 会留空，M3 表现为「缺少食材」；这是诚实且可修复的 |
| 单位自由输入 vs 枚举 | picker + 自由输入 | 仍可能出现同义单位并存；不做猜测性映射 |
| 直接改 002 vs 新增 005 | 直接改 + 重置 dev 库 | 违反 spec「已应用迁移不可修改」的字面要求；但项目未上线、无生产数据，留下开发期补丁迁移的长期成本更高。**上线后此例外不再适用** |

## 10. 回退点

- 迁移改动前先备份 dev 库（或直接重置，dev 库无价值数据）。
- 后端改动是增量（新路由），回退旧镜像不影响已有数据。
- 前端 mock 路径始终可用，`VITE_API_MODE=mock` 可随时退回原型。
