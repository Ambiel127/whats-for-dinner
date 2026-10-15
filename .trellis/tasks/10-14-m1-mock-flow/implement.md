# M1 实施计划

> 归属父任务 M1。实施前读父任务 `prd.md`、`design.md`、`implement.md`，以及 `.trellis/spec/frontend/` 全部 7 份。

## 前置

- [x] M0 已完成并提交（`6c1a204`）：骨架、登录会话、`api/client.ts` 接口、`theme.css` token、四态组件基座已就位。
- [ ] 确认 `src/web/api/mock.ts` 的 fixtures 覆盖 M1 需要的全部数据形态（含空态、错误态、临期、部分匹配、最近做过）。

## 实施顺序

### 1. fixtures 与 mock 补全

- 按 `src/shared/schemas.ts` 的 DTO 补齐 `fixtures.ts`：库存若干（含零数量、含无到期日、含已过期）、菜谱若干（含完整步骤）、推荐结果（含 full/partial、含 recentlyCooked）。
- 提供可控的失败与空态开关，供四态验证使用；不把开关泄漏到生产路径。

### 2. 组件层

- 按 `frontend/component-guidelines.md` 实现 `components/`：`AppShell`、`BottomNav`、`SegmentedTabs`、`RecipeCard`、`IngredientRow`、`QuantityStepper`、`StatusBadge`、`EmptyState`、`ErrorNotice`。
- 状态一律语义化：`--color-soon` 表示临期、`--color-miss` 表示缺少；状态必须有文字，不能只靠颜色。

### 3. 页面层

- `screens/auth/LoginScreen`、`screens/inventory/InventoryListScreen`、`InventoryFormScreen`、`screens/recommend/RecommendScreen`、`screens/recipes/RecipeDetailScreen`、`screens/consume/ConsumeConfirmScreen`、`ConsumeHistoryScreen`。
- 每个页面四态齐全；数据经 `hooks/` 取，页面不直接调 `fetch`，不读 `import.meta.env.VITE_API_MODE`。

### 4. 真机项

- 逐项落实 `frontend/quality-guidelines.md` 的 Manual Verification 清单。

## 验证

```bash
npm run typecheck
npm run lint
npm test
npm run build
VITE_API_MODE=mock npm run dev
```

- 测试覆盖 `frontend/quality-guidelines.md` 的 Must-be-tested 表：推荐排序与缺失标注、扣减预填与单位不同时不换算、撤销、最近做过 14 天、过期仍可选、核对页确认与取消、四态。
- 测试一律走 `api.mock`，禁止真实网络请求。
- iPhone Safari 真机访问开发服务器走查；用户给出反馈。

## 回退点

- 若某页面在真机上出现布局问题，先修布局再继续下一页，不累积。
- 若 mock 数据形态不足以支撑某交互，先补 fixtures 再写页面，不在组件里内联假数据。
