# M1 mock 全流程：线上可点通全部页面

## 归属

父任务 `.trellis/tasks/09-29-wfd-product-planning` 的里程碑 M1。需求背景、用户范围与技术方案见父任务的 `prd.md` 与 `design.md`；本文件只定义 M1 的交付范围与验收标准，不重复父任务内容。

## Goal

在写任何后端领域逻辑之前，用 mock 数据把完整交互闭环跑通，让用户在真机上走查并给出反馈。这一步是 UX 验证，不是功能交付。

## 交付范围

- 把静态原型 `.trellis/tasks/09-29-wfd-product-planning/prototype/wfd-prototype-v1.html` 拆成真实 React 组件，落在 `src/web/screens/` 与 `src/web/components/`。
- 全部页面从 `api` 取数，不内联假数据；数据由 `src/web/api/mock.ts` + `fixtures.ts` 提供。
- 覆盖页面：登录、库存列表、库存录入、推荐（临期优先 / 手动多选）、菜谱详情、扣减确认、撤销。
- 每个页面实现四态：loading / error / empty / populated。
- iPhone Safari 真机必选项：`-apple-system` 字体栈、`env(safe-area-inset-*)`、`100dvh`、`overscroll-behavior: none`、`-webkit-tap-highlight-color`、≥ 44px 触控目标。
- 视觉只引用 `src/web/theme.css` 的语义 token，不出现十六进制或魔法像素。

## 明确不做

- 不实现任何真实后端领域逻辑（库存、推荐、扣减的持久化与规则属于 M2–M4）。
- 不接入外部菜谱 API 或 OCR。
- 不新增前端依赖（组件库、表单库、状态库）。

## 验收标准

- `VITE_API_MODE=mock` 下 `npm run dev` 可点通全部页面，无死链、无白屏。
- 每个页面在请求失败时显示可恢复的错误提示与重试入口；空数据时显示 empty 态。
- 推荐页两个入口均可操作：手动多选主食材（库存内外均可选）优先展示完整匹配，结果不足时标注部分匹配；到期日优先排序生效。
- 菜谱详情在应用内展示完整步骤，不只跳外链。
- 看菜谱不触发扣减；扣减确认可调整数量、补充菜谱外实际用到的库存项、使用「用完」；撤销后库存数量回滚且记录仍可见。
- iPhone Safari 真机走查通过：底部导航不被 Home Indicator 遮挡、无页面级橡皮筋滚动、所有可点控件单手可及且 ≥ 44px。
- `npm run typecheck`、`npm run lint`、`npm test`、`npm run build` 全部通过。
- 用户真机走查并给出反馈（本里程碑的主要目的）。
