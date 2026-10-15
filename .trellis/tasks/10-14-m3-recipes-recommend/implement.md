# M3 实施计划

> 归属父任务 M3。实施前读父任务 `prd.md`、`design.md`、`implement.md`，以及 `.trellis/spec/backend/` 全部 5 份与 `.trellis/spec/frontend/` 相关 3 份。

## 前置

- [ ] M2 完成：库存可用且 `http` 已启用。
- [ ] 用户并行校对原创中文家常菜内容（口味、食材别名、用量单位、步骤详略）。**该工作不阻塞代码实现**，M3 代码先用 fixture 验证。

## 实施顺序

### 1. 菜谱结构与 source 接口

- `modules/recipes/sources/source.ts` 定义 `RecipeSource`；`local.ts` 实现本地许可菜谱。
- 菜谱数据模型覆盖：标题、来源/署名、食材列表（规范化映射、来源单位与数量）、步骤、来源链接、图片授权信息。
- 服务层**不 branch on provider 名称**。

### 2. 菜谱持久化

- `recipes` 表只存本地原创或许可明确内容；**不为 provider payload 预留列**。

### 3. 食材匹配

- `modules/inventory/ingredient-matching.ts`：纯函数，无 I/O；表驱动测试。
- 别名覆盖是推荐质量的主要来源；商品名与菜谱原料名不总是一回事，映射需可校正。

### 4. 推荐

- `modules/recommend/service.ts`：只依赖规范化食材与菜谱结构，不知道原始来源字段格式。
- 两个入口；full 优先；到期日只影响排序；最近做过只加标识。

### 5. 前端

- `RecommendScreen` 接真实推荐；`RecipeDetailScreen` 展示完整步骤与署名。

## 验证

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

- 单测：full 优先于 partial；到期日排序；14 天边界（恰好 14 天）；过期仍可推荐；空库存走 empty。
- 手工验收：两个入口均可操作；已有/缺少标签正确；最近做过不改变排序。

## 回退点

- 若内容未就绪，代码仍以 fixture 通过测试，产品可上线但推荐覆盖面有限——需明确告知用户，而非静默降级。
