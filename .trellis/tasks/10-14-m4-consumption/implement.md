# M4 实施计划

> 归属父任务 M4。实施前读父任务 `prd.md`、`design.md`、`implement.md`，以及 `.trellis/spec/backend/` 全部 5 份与 `.trellis/spec/frontend/` 全部 7 份。

## 前置

- [ ] M3 完成：推荐可用。
- [ ] M0 的部署验证项补完（若当时被证书/DNS/端口阻塞）。

## 实施顺序

### 1. 事件模型

- `consumption_events` + `consumption_event_items` 迁移；**history 行永不删除**。
- 事件记录**实际发生**的数量，不是请求的数量。

### 2. service 层

- `confirm()`：单事务遍历明细、clamp 到剩余量、写当前库存与事件。
- `undo()`：新事务，加回实际扣减量、新增撤销事件、原事件 `status` 置 `undone`。
- 重复提交幂等：同一 intent 不产生两条 applied 事件。

### 3. 前端

- `ConsumeConfirmScreen`：默认项与预填、调整、补充库存项、「用完」；单位不同不预填。
- 撤销入口与 `ConsumeHistoryScreen`。
- mutation **不自动重试**；成功后失效 `inventory` / `consumption` / `recommendations`。

### 4. 端到端与部署

- 走通完整链路；真机与桌面检查。
- 生产构建 + `docker compose up --build` 部署到真域名。

## 验证

```bash
npm run lint && npm run typecheck && npm test && npm run build
docker compose config && docker compose up --build
```

- 单测覆盖 `backend/quality-guidelines.md` 的 Data-Integrity 表：扣减原子性、库存不为负、撤销恢复实际量、撤销非破坏性、手动更正不改历史、零数量隐藏不删除、最近做过派生、无重复扣减。
- 手工验收：单位不换算、撤销记录留存、过期库存仍可展示/推荐、7 天滑动会话、3 份备份滚动。

## 回退点

- 生产 schema 更新前生成可验证备份；回退旧镜像保留数据卷，不通过删除数据回退。
