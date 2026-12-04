# v1.0 对抗性审查问题台账

## 当前独立复审状态（2026-12-03）

最终实施已获批准（主会话m06296），task.json保持 `in_progress`，不归档。本地实现及逐项回归状态如下；“本地通过”依据最终依赖树server269/web111分项目结果及源码检查，不代表combined命令、镜像、浏览器/真机或线上验收通过。最后补齐数量输入和单位核对按钮的44px触控高度，定向16项及两文件lint通过；全量结果是该小补丁之前的证据。完整命令见 implement.md 最后验证记录及 research/dependency-audit.md。

| 编号 | 当前状态与行为 | 实现与定向回归证据 |
| --- | --- | --- |
| F01 | 已修，本地通过；匹配路由鉴权、API catch-all受保护 | `src/server/http/auth-plugin.ts:51`；`src/server/modules/auth/security.test.ts:86` |
| F02 | 原修复保留；忽略规则/种子构建通过，干净最终镜像待验 | `.dockerignore:14`；`src/server/db/restore.test.ts:81`；build含372条种子 |
| F03 | 已修，本地通过；撤销先验整笔单位/存在性，无部分写入 | `src/server/modules/consumption/service.ts:142`；`src/web/lib/mock-consumption.test.ts:189`；service/HTTP撤销测试 |
| F04 | 已修，本地通过；任意非空目标默认拒绝、别名/侧文件保护 | `src/server/db/restore.ts:54`；`src/server/db/restore.test.ts:259` |
| F05 | 已修，本地通过；旧目标先保全含已提交WAL的一致性快照 | `src/server/db/restore.ts:80`；`src/server/db/restore.test.ts:279` |
| F06 | 已修，本地通过；失败退出锁定并可重试，取消读/清缓存 | `src/web/hooks/useSession.tsx:135`；`src/web/hooks/session-boundary.test.tsx:77` |
| F07 | launcher/runtime交付代码和文件回归通过；镜像node用户恢复待验 | `Dockerfile:54`；`src/server/db/restore.test.ts:81`；`scripts/restore.mjs:3` |
| F08 | 已修，本地通过；有界10次/600000ms失败队列及429 | `src/server/modules/auth/service.ts:62`；`src/server/modules/auth/security.test.ts:52` |
| F09 | 已修，本地通过；规范化精确名/明确别名，无包含层 | `src/server/modules/ingredients/resolver.ts:62`；`src/server/modules/ingredients/resolver.test.ts:57` |
| F10 | 已修，本地通过；CalendarDate严格写入，IsoDate兼容旧读取 | `src/shared/schemas.ts:20`；`src/server/modules/inventory/inventory.test.ts:485`非法日历create/update回归 |
| F11 | 已修，本地通过；真实到期升序含负天数，null最后 | `src/server/modules/recommend/service.ts:161`；`src/server/modules/recommend/service.test.ts:272` |
| F12 | 零命中过滤已修，本地通过；旧数量阈值已废弃，不恢复 | `src/server/modules/recommend/service.ts:151`；`src/server/modules/recommend/service.test.ts:159`；RecommendScreen分区回归 |
| F13 | 已修，本地通过；不因reconnect/focus或暂停retry后台续期 | `src/web/App.tsx:35`；`src/web/hooks/useSession.test.tsx:101`；`src/web/App.test.ts:30` |
| F14 | 已修，本地通过；同单位需求合并、唯一批次行 | `src/web/screens/consume/consume-utils.ts:6`；`src/web/screens/consume/consume-utils.test.ts:14` |
| F15 | 已修，本地通过；按到期分配、缺口和实扣反馈 | `src/web/screens/consume/ConsumeConfirmScreen.tsx:143`结果面板；`src/web/screens/consume/ConsumeConfirmScreen.test.tsx:225` |
| F16 | 已修，本地通过；清空=null，非法/超量阻止，不静默截断输入 | `src/web/components/QuantityStepper.tsx:64`；`src/web/screens/consume/ConsumeConfirmScreen.test.tsx:164` |
| F17 | 已修，本地通过；本次新鲜读取初始化，最新事实与数量草稿分离 | `src/web/screens/consume/ConsumeConfirmScreen.tsx:50`；`src/web/screens/consume/ConsumeConfirmScreen.test.tsx:201` |
| F18 | 已修，本地通过；初查失败error及显式retry | `src/web/hooks/useSession.tsx:63`；`src/web/hooks/useSession.test.tsx:124` |
| F19 | 已修，本地通过；离页迟到无导航，代际屏障阻旧会话副作用 | `src/web/screens/inventory/InventoryFormScreen.tsx:158`；`src/web/screens/consume/ConsumeConfirmScreen.test.tsx:241`；session-boundary旧mutation回归 |
| F20 | 已修，本地通过；mode/ingredientIds进入URL，返回保留选择 | `src/web/screens/recommend/RecommendScreen.tsx:28`；`src/web/screens/recommend/RecommendScreen.test.tsx`详情返回回归 |
| F21 | 已修，本地通过；mock保存原名，按当前词表重解析 | `src/web/lib/mock.ts:123`；`src/web/lib/mock-business.test.ts:4` |
| F22 | 已修，本地通过；共享schema/迁移/FK/CHECK校验，副本升级1–6 | `src/server/db/validate.ts:91`；`src/server/db/restore.test.ts:137`及历史版本矩阵 |

## 补充风险与未关闭门禁

- 静态缓存已修，本地临时目录7项回归通过：`src/server/static.ts:24`、`src/server/static.test.ts:40`。实际哈希资产200/304可immutable，入口/manifest/SW/fallback等no-cache，API不返回SPA。
- 依赖最小同major固定升级及lock已同步；React/ReactDOM保留19.3.0。生产告警4→2（剩2 moderate），全部18→4（剩4 moderate），见 research/dependency-audit.md。glob/minimatch父范围不允许安全major，需另行批准方案；生产告警未豁免。
- typecheck/lint/build通过；server15文件269项、web16文件111项分别通过。combined命令worker退出3765269347未通过，60秒超时尝试也不算通过。
- 普通npm ci因缺MSVC C++ workload失败；ignore-scripts和现存binding测试不能代替clean install。本机Node22.22.1低于jsdom等四包22.22.2最低补丁，支持环境待验证。
- Docker engine不可用：F02/F07最终镜像/隔离卷/node用户执行未验；compose config仅静态配置。浏览器、iPhone/Android和本次HTTPS未验。旧部署证据不代替本轮改动验收。
- 历史事件/错误映射不自动修复。依赖阶段已联网审计并最小升级，详见审计报告；最后独立复审未再次联网或改依赖。整个实施未修改workflow/deploy.sh、真实数据或暂存区，无commit/push/deploy。

## 原始台账（历史记录，不作为当前状态）

以下保留原始7项P1/15项P2的描述和旧锚点。“待核对”“当前仍未复制”“待审批”等仅反映规划建账时点，当前以本文件上表及最终依赖记录为准。

## 原 P1

| 编号 | 原发现与原锚点 | 当前核对/预期验收 |
|---|---|---|
| F01 | 编码路径绕过鉴权 `src/server/http/auth-plugin.ts:35-58` | 待核对；普通/编码等价读写路径未登录均不得成功，公开路由不扩大 |
| F02 | Docker ignore 排除源码菜谱 `src/server/data` | **当前已改为根 /data、/backups**；保留干净最终镜像构建/种子加载回归 |
| F03 | 跨单位撤销错误加回 `src/server/modules/consumption/service.ts:143-144` | 待核对；不换算、不改历史，冲突整笔不产生库存/事件变化并给出解决提示 |
| F04 | 非 DATA_DIR 已有恢复目标会被覆盖，残留 WAL 导致假成功 `scripts/restore.mjs:132-155` | 待核对；已有目标默认拒绝，所有目标统一防覆盖与 WAL 验证 |
| F05 | force 只保留主库导致已提交 WAL 丢失 `scripts/restore.mjs:135-151` | 待核对；替换前一致性回退副本必须包含 WAL 已提交事务 |
| F06 | logout 吞错伪成功且敏感缓存未清 `src/web/hooks/useSession.tsx:75-92` | 待核对；失败不可显示服务端已退出，保留重试，取消在途读并清理敏感缓存 |
| F07 | 最终镜像缺 `scripts/restore.mjs` `Dockerfile:44-46` | **当前仍未复制 scripts**；工具及依赖进入最终镜像，临时卷恢复演练 |

## 原 P2

| 编号 | 原发现与原锚点 | 当前核对/预期验收 |
|---|---|---|
| F08 | 登录缺应用限速 `src/server/modules/auth/service.ts:61-65` | 待核对；有界节流、恢复入口、可信来源策略，不信任任意 forwarded 头 |
| F09 | 包含匹配用于食材身份 `src/server/modules/ingredients/resolver.ts:83`、`src/server/modules/ingredients/service.ts:63,126-127` | 待核对；牛奶巧克力与牛奶可独立创建/关联，精确规范名/别名仍匹配 |
| F10 | 无效日历日期可保存 `src/shared/schemas.ts:15-17` | 待核对；拒绝 2026-02-31、接受合法闰日，不静默归一化 |
| F11 | 排序忽略已过期负数 `src/server/modules/recommend/service.ts:150` | 待核对；更早到期包括已过期，不隐藏或宣称食品安全 |
| F12 | 手动推荐零命中被当 partial / 旧不足阈值规则 | **阈值问题已被父 PRD/M4 完整、部分分区且不设阈值的决策取代**；不得恢复旧阈值。零命中仍须核对；完整=全选命中，部分=至少一项但非全选 |
| F13 | 重连后台续期 `src/web/App.tsx:34-39`、`src/web/hooks/useSession.tsx:33-39` | 待核对；非主动 reconnect/focus/轮询不触发续期，主动操作正常续期 |
| F14 | 重复原料生成同库存件重复行 `src/web/screens/consume/ConsumeConfirmScreen.tsx:65-89` | 待核对；同库存件提交一次，同单位可合并，不跨单位计算 |
| F15 | 多批次只选首批，实际少扣无反馈 `src/web/screens/consume/ConsumeConfirmScreen.tsx:69-95,169-171` | 待核对；分配策略需明确，展示相关批次及不足，提交后按事件实际量反馈 |
| F16 | 数字输入无法清空，显示99却提交4 `src/web/components/QuantityStepper.tsx:26-39,64-67` | 待核对；编辑中可空，非法/超限明确反馈，显示与提交一致 |
| F17 | 草稿旧缓存库存事实不更新 `src/web/screens/consume/ConsumeConfirmScreen.tsx:61-89,196-213` | 待核对；新鲜初始化，区分用户草稿与实时库存事实，冲突可恢复 |
| F18 | 首次 session 失败永久加载 `src/web/hooks/useSession.tsx:53-59`、`src/web/App.tsx:74-79` | 待核对；明确错误及手动重试，不把网络故障当匿名 |
| F19 | 离页后旧 mutation 响应强制跳转 `src/web/screens/consume/ConsumeConfirmScreen.tsx:169-171` | 待核对；结果写入与缓存刷新可完成，但不打断新页面 |
| F20 | 返回推荐模式与选择丢失 `src/web/screens/recommend/RecommendScreen.tsx:27-32` | 待核对；推荐→详情→返回保留入口、选择和结果，不用 localStorage 存敏感数据 |
| F21 | mock 菜谱映射固化 `src/web/lib/mock.ts:202-220` | 待核对；先菜谱后食材与 live 动态解析一致 |
| F22 | 空 SQLite 被认作应用备份 `scripts/restore.mjs:49-81,104-109,155-164`、`src/server/modules/backup/service.ts:63-71` | 待核对；完整性不够，验应用 schema/version；不支持的库拒绝且不碰目标 |

## 后续任务记录中的补充风险

- `src/server/static.ts:25-26` 全局一年 immutable 包含非哈希资源，当前仍存在；需纳入发布正确性修复，而非 PWA API 缓存泄漏（后者原审查未发现）。
- M4 implement.md 生产依赖审计曾有 1 high / 3 moderate、全部依赖 17 项告警。这是历史包级结果，未重新联网审计，不等价于应用可利用性已证实。用户已同意纳入本次重新复审与必要最小安全升级，不擅自 audit fix 或读远端日志。
- Docker 构建、可信 IP HTTPS、数据保留已有后续部署成功证据（12-01 任务 run-47044586189-success.md）；不能继续当作从未验证。该证据不代替本次改动后的最终镜像、浏览器及真机回归。
- 历史错误扣减不能由当前库存可靠反推实际量；禁止自动修正旧事件。真机、压力/供应链全面验证与当前本地回归分开记录。

## 当前复核及用户决策汇总

- F01/F03–F11/F13–F22 仍有现状缺口；F02已修仅回归；F12完整/部分分区已修、阈值已废弃，但零命中进入partial仍需修。静态依据不冒充新动态集成复现。
- 已确认 F14/F15：同单位需求合并，按实际到期日升序逐批预填，无日期最后，每件可改，不足提示，不换算，最后一次确认。
- 已确认 F09/F21：名称规范化后精确名或明确别名匹配，包含层移除，已有库存关联不批量改写。
- 已确认 F12补充：临期推荐仅保留至少一项正库存匹配，过期正库存不排除；空结果引导录入/手动选择。
- 阶段范围、运维/限流取舍及依赖升级边界已写PRD/design/implement，待最终摘要统一审批；未实施。
