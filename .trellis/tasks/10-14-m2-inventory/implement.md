# M2 实施计划

> 归属父任务 M2。实施前读父任务 `prd.md`、`design.md`、`implement.md`，以及 `.trellis/spec/backend/` 全部 5 份。

## 前置

- [x] M0 已交付 `db/connection.ts`、`db/migrate.ts` 与 `002_inventory.sql` 基线。
- [ ] 确认 M1 已完成：前端页面已从 `api` 取数，切换实现不应改动任何页面。

## 实施顺序

### 1. schema 与迁移

- 补齐 `ingredients`、`ingredient_aliases`、`inventory_items` 的迁移；**已应用的迁移不可修改**，变更走新文件。
- 索引与约束依 `backend/database-guidelines.md`：`CHECK (quantity >= 0)`、`idx_inventory_expiry`。

### 2. repository 层

- 每查询一个函数，参数化，返回 `camelCase` DTO；`snake_case` 不出 repository。
- 零数量过滤写在 SQL 内（`quantity > 0`），排序 `ORDER BY expiry_date IS NULL, expiry_date`。

### 3. service 层

- 录入校验、手动更正、归零、删除规则；有历史关联时拒绝物理删除（`ConflictError`）。

### 4. 常用食材与单位

- 规范化食材与别名的增改；默认单位管理。

### 5. 前端切换

- `src/web/api/index.ts` 的 live 路径启用 `http.ts`；未实现域返回文档化空态。
- 录入与编辑页面接真实 API，四态保持。

## 验证

```bash
npm run typecheck && npm run lint && npm test && npm run build
docker compose config
```

- 单测：临时库验证约束与迁移；零数量隐藏但可查；手动更正不产生事件；有历史时删除被拒。
- 手动验收：同食材多批次独立；到期日留空可存；容器重建后数据保留。

## 回退点

- 迁移前生成可验证备份；迁移只做前向兼容，回退旧镜像保留数据卷。
