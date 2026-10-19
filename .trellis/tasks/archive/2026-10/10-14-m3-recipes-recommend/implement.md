# M3 实施计划

> 归属父任务 M3。实施前读父任务 `prd.md`、`design.md`、`implement.md`，以及 `.trellis/spec/backend/` 全部 5 份与 `.trellis/spec/frontend/` 相关 3 份。

## 前置

- [ ] M2 完成：库存可用且 `http` 已启用。
- [ ] HowToCook 仓库可获取（git submodule 或构建期下载）；`LICENSE` 仍为 The Unlicense。

> 内容不再需要用户校对：HowToCook 是已发布的成熟内容，授权明确。用户只需在验收时抽查导入结果。

## 实施顺序

### 1. 数据模型

- `005_recipes.sql`：`recipes` / `recipe_ingredients` / `recipe_steps` 三表，含表注释与字段注释（`.trellis/spec/backend/database-guidelines.md` 要求）。
- `RecipeSource.url` 改为 `z.url().nullable()`（`src/shared/schemas.ts`）；同步更新 fixtures 与受影响测试。
- 仓储层 `modules/recipes/repository.ts`：SQL 只在这一层。

### 2. HowToCook 导入脚本

- `scripts/import-howtocook.mjs`：解析 372 道 Markdown → `src/server/data/recipes.json`。
- 解析要点：三种列表符号（`-`/`*`/`+`）；`## 计算` 的中文数字与范围值容错；解析失败保留 `rawText` 且数量置 null；工具词表标记 `isTool`。
- 产物进版本库，可 diff。
- 单测：用少量 fixture Markdown 验证解析器（不依赖 HowToCook 仓库存在）。

### 3. 菜谱 source 与写入

- `modules/recipes/sources/local.ts`：实现真实版本（当前是返回空数组的 M0 占位），从 `recipes.json` / SQLite 读取。
- `modules/recipes/service.ts`：`RecipeImportInput` 的**唯一写入函数**，三条录入路径共用。
- **硬约束**：写入前校验 `license` 非空且已知；否则拒绝。菜谱侧只调 `resolveIngredientByName`（只读），**绝不调 `ensureIngredientForName`**。

### 4. 食材匹配

- 扩展 `modules/ingredients/service.ts` 的 `resolveIngredientByName` 到第 2 级（别名表）与第 3 级（双向包含，最长匹配）。
- 保持「有序、首个命中即停」；不另起一套匹配。
- 表驱动单测：`白菜`/`小白菜`/`娃娃菜` 不互相匹配；`大西红柿` 匹配 `西红柿`。

### 5. 推荐

- `modules/recommend/service.ts`：只依赖规范化食材与菜谱结构，不 import `sources/*`，不 branch on `provider`。
- 两个入口；full 优先；到期日只影响排序；最近做过只加标识。
- 基础调味品词表（`src/shared/pantry-staples.ts`）：盐/糖/油/醋等不参与 full/partial 判定。

### 6. 前端

- `RecommendScreen` 接真实推荐；`RecipeDetailScreen` 展示完整步骤与署名。
- 新增 `RecipeImportScreen`（JSON 粘贴为主 + 文件上传为辅）。
- 新增 `RecipeFormScreen`（手动新增单个菜谱）。
- `ProfileScreen` 的「菜谱管理」占位改为真实入口。

### 7. 后端路由

- `modules/recipes/routes.ts`：列表 / 详情 / 导入 / 手动新增。
- `modules/recommend/routes.ts`：推荐查询。
- 全部走既有鉴权与错误信封（`error-handling.md`）。

## 验证

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

- 单测：full 优先于 partial；到期日排序；14 天边界（恰好 14 天）；过期仍可推荐；空库存走 empty。
- 单测：导入不创建食材（断言导入前后 `ingredients` 行数不变）。
- 单测：`license` 缺失/未知被拒绝。
- 单测：解析器对三种列表符号、中文数字、范围值、无法解析行的处理。
- 手工验收：两个入口均可操作；已有/缺少标签正确；最近做过不改变排序；手动新增可被推荐；JSON 导入合法/非法两条路径。

## 回退点

- `005_recipes.sql` 是纯新增表，不触碰已有表；回退 = 恢复备份。
- `recipes.json` 进版本库，不依赖 HowToCook 上游可用性；极端情况下清空 JSON，产品仍可运行（手动新增 + JSON 导入），但推荐覆盖面为零——需明确告知用户，而非静默降级。
