# 既有审查项：当前代码只读核对

> 本文是研究时点证据；后续用户已确认多批分配、精确名/明确别名、临期零命中过滤。本文“仍需用户决策”记录历史，不是当前未决项；以任务 prd.md/design.md 为准。

## 研究目录约定与证据边界

- `research/` 仅放规划研究 Markdown；文件用主题 kebab-case 命名，同主题更新原报告，不放凭据、生产数据或构建产物。任务归档时随任务保留。
- 本报告为静态源码核对，未运行测试或浏览器复现，不代表修复、上线或真机验收。
- 用户指定任务为 `.trellis/tasks/12-03-v1-audit-fixes`；`python ./.trellis/scripts/task.py current --source` 实际返回 none/source none。未 start、未创建任务、未修改任务状态。
- 已读当前 PRD、父任务 PRD、M4 implement，以及 frontend index/state-management/hook/component/quality/type-safety 规范。未联网、未读取真实凭据、未提交部署、未派 implement/check。
- 研究代理上级要求持久化发现，因此唯一写入是本研究文件；这与本轮用户要求完全不写文件存在冲突，不声称全程零写入。

## 1. logout 吞错伪成功及敏感 Query 清理

**现状：仍存在。** 服务端退出失败仍强制写 anonymous，没有显示失败；cookie 可能仍有效，后续 session 请求可恢复 authenticated。退出和 401 均未移除业务缓存。invalidate 不是清理，还可能触发活跃查询重新读数。

**证据：** `src/web/hooks/useSession.tsx:75-92` catch 吞错、写 anonymous、仅 invalidate 非 session；`src/web/hooks/useSession.tsx:42-49` 401 只写 session；`src/web/screens/profile/ProfileScreen.tsx:89-95` 无等待/错误/重试显示；`src/server/modules/auth/routes.ts:40-48` 服务端成功路径才撤销并清 cookie。

**最小修复：** 服务端退出失败显示明确失败与重试，不宣称已安全退出；成功退出与 401 统一取消在途业务查询并移除非 session 的敏感缓存，保留 session observer。避免用 invalidate 代替清理，避免直接 clear 整个 client；同时防迟到响应/旧 mutation 在会话切换后回填或跳转。若需要 queryFn 的 AbortSignal，应贯通 HTTP；单独删缓存并不能取消服务器已经提交的 mutation。

**验收：** logout 网络错误/500 显示失败且可重试；成功退出后库存/食材/菜谱/推荐/历史查询不可再从旧缓存读出；401 同样清理；延迟读请求及旧 mutation 完成不恢复旧账号视图；刷新后已成功退出的会话仍 anonymous。

**仍需用户决策：** 无必须新增的产品决策。建议默认采用“退出失败留在当前页并重试”，不新增离线本地锁屏功能；如要失败时仍本地隐藏数据，应另明确“服务器退出未确认”，不能伪装成功。

## 2. reconnect 后台续期

**现状：仍存在。** 已禁轮询和窗口聚焦刷新，但未禁 reconnect 自动刷新。Query staleTime=0，恢复网络可自动 GET session/库存等；后端对这些 API 请求一律续期，不辨用户活动。

**证据：** `src/web/App.tsx:31-43` 无 refetchOnReconnect 设置；`src/web/hooks/useSession.tsx:33-39`；`node_modules/@tanstack/query-core/src/queryClient.ts:1110-1113` 默认 refetchOnReconnect = networkMode !== 'always'；`node_modules/@tanstack/query-core/src/query.ts:597-603` reconnect refetch 并恢复暂停请求；`src/server/http/auth-plugin.ts:64-80` 每个 API 请求解析并续 cookie；`src/server/modules/auth/service.ts:93-105` touchSession。

**最小修复：** 默认 `refetchOnReconnect: false`，用户显式操作再刷新。不应把 networkMode='always' 当作修复替代品。额外审视断网时暂停的请求/自动 retry：关闭 reconnect refetch 不会自动禁止 retryer.continue；若严格禁止所有无主动操作的延期请求续期，需要请求活动语义与服务端续期配合，而非仅改一个选项。

**验收：** 已登录静置且无在途请求，offline→online 不新增业务/session GET，DB expiresAt 与 Set-Cookie 不变；用户显式刷新可读最新数据并续期；另覆盖断网中暂停读取/自动重试的恢复，明确不把这类恢复当作新用户活动。

**仍需用户决策：** 无。父 PRD 已规定后台非主动行为不续期；暂停请求恢复是实现设计边界，不必重问是否允许后台保活。

## 3. 重复原料生成重复扣减行

**现状：前端仍存在，后端已拒绝重复商品，因此通常表现为确认失败，而非重复实扣。** 循环每条 recipe ingredient 都 find 同一个库存项并 push，Set 只 add、不用于判断。行 key 和 quantities 的键重复，最终提交重复商品。

**证据：** `src/web/screens/consume/ConsumeConfirmScreen.tsx:65-89`；`src/web/screens/consume/ConsumeConfirmScreen.tsx:153-157`；`src/web/screens/consume/ConsumeConfirmScreen.tsx:190-193`；`src/server/modules/consumption/service.ts:70-76` 重复 itemId 直接 validation error，事务不落库。

**最小修复：** 按 inventoryItemId 唯一构建草稿与请求；同原料多条用量不能静默让 Object.fromEntries 后值覆盖前值。保留各条参考用量；未明确合并规则时重复原料不自动猜总量，交用户确认。后端重复校验继续保留。

**验收：** 菜谱同原料出现两次，只出现一个对应商品行且无 duplicate key，提交 itemId 唯一；同单位/异单位/未标数量均有明确参考、不自动换算；直接提交重复商品仍失败且不改库存/历史。

**仍需用户决策：** 重复原料的默认预填策略：同单位数量相加，还是只展示参考并留空确认。建议默认留空，避免把不同步骤的重复描述误当作独立用量；这是不同于“请求商品去重”的产品策略。

## 4. 多批次默认只扣首批、实际少扣无反馈

**现状：两部分均仍存在。** 默认只 find 第一件，其他同食材批次只能通过“菜谱外”补充选择；不分配总需求。预填可超过首批库存，后端按该商品剩余 clamp，前端丢弃返回事件并直接回详情，不告知实扣少于请求。后端“实际量记账/撤销”已修，不应再次报成历史量错误。

**证据：** `src/web/screens/consume/ConsumeConfirmScreen.tsx:66-84`、`src/web/screens/consume/ConsumeConfirmScreen.tsx:93-95`、`src/web/screens/consume/ConsumeConfirmScreen.tsx:169-171`；`src/server/modules/consumption/service.ts:80-104` clamp、零行跳过、全零409、仅实际量入事件。

**最小修复：** 同原料可选择的批次明确展示，补充同食材批次不标成“菜谱外”；默认量不超单批量，明确剩余需求未分配。保留既有后端 clamp 契约，前端比较请求与返回事件，展示每项实际扣减/未扣或不足后再完成反馈，不能自动按其他单位换算补足。

**验收：** 需求5、同单位批次2+4：批次均可辨识，分配总量不超过需求且单批不超库存；某一批次独立扣减不能静默当作总需求已满足；并发库存减少、混合零库存、全零409均有反馈；历史及撤销只使用实际量，不多扣。

**仍需用户决策：** 默认自动按到期顺序跨同单位批次分配，还是列批次让用户选择。建议前者但必须展示并允许改；不同单位始终不自动换算。是否用 toast/结果面板是设计细节，不必索要用户决策。继续沿用既有 clamp，不重新索要“超量是否拒绝”的已定契约。

## 5. QuantityStepper 无法清空 / 显示99提交4

**现状：仍存在；显示99提交4有特定前提。** 清空输入不调用 onChange(null)，外部 value 非空时 render 又恢复文本。若当前 value 已经是4、max=4，输入99后父值仍4、lastSynced也4，文本保留99，提交却取4；若由3变4则 value 变化可能触发同步，不能说每次99都必现。

**证据：** `src/web/components/QuantityStepper.tsx:18-19` 回调不能表达 null；`src/web/components/QuantityStepper.tsx:26-39` 文本同步与 clamp；`src/web/components/QuantityStepper.tsx:64-68` 仅有限数值上报；`src/web/screens/consume/ConsumeConfirmScreen.tsx:153-156` 从 quantities 提交。

**最小修复：** onChange 接受 number|null，空串明确上报 null；数值与显示使用一致的有效值或明确失焦校验，不允许静默 clamp 后仍展示不同文本。超限需规范化为实际值并告知，或显示错误并阻止提交；处理负数、小数和非法输入。

**验收：** 已填值可清空且该行不提交；value=max=4时输入99，不能显示99却提交4；输入0、小数、负数、用完、加减、外部上限变化均保证显示/有效值一致。

**仍需用户决策：** 无必须新增的产品决策；建议超限显示可理解错误并阻止确认，不静默改值。

## 6. 确认草稿用旧库存、不更新事实

**现状：仍存在。** rows 存完整 InventoryItem 快照且只初始化一次。刷新后下拉框和 fillMax 用新 items，而行名称/库存/单位/max仍用旧 row.item；“用完”甚至可能设成新库存、但 stepper 上限还是旧量。保留用户数量草稿合理，不代表事实字段也应冻结。

**证据：** `src/web/screens/consume/ConsumeConfirmScreen.tsx:23-30`、`src/web/screens/consume/ConsumeConfirmScreen.tsx:51-65`、`src/web/screens/consume/ConsumeConfirmScreen.tsx:92-95`、`src/web/screens/consume/ConsumeConfirmScreen.tsx:143-146`、`src/web/screens/consume/ConsumeConfirmScreen.tsx:195-214`。

**最小修复：** 草稿只存选中itemId和用户意图数量，事实字段从最新 inventory 按id派生；商品消失/用完/单位变化显示失效并要求重核，不静默删行。刷新不覆盖用户输入，不默默扩大扣减；提交前需可恢复地核对最新库存。仍保留服务端事务校验与实际量反馈。响应不明的重试保留原 key 和原请求，不因刷新自动生成新 key；修改已发意图仍遵守现有409/重新进入契约。

**验收：** 确认页内替换库存查询结果：行文案/max/单位更新，数量草稿保留；删商品/归零/改单位有可行动提示；不能以旧单位无提示提交；响应丢失后刷新/重试不重复扣减。

**仍需用户决策：** 无。是否重排用户已选行与事实刷新可分离，默认保留行序及输入。

## 7. session 初始失败无错误重试

**现状：仍存在。** 初查在一次自动 retry 后失败且无 data 时仍被映射为 unknown；RequireSession 永远“正在检查”。Context error仅承载登录错误，不暴露 sessionQuery.error/refetch。

**证据：** `src/web/hooks/useSession.tsx:20-25`、`src/web/hooks/useSession.tsx:33-39`、`src/web/hooks/useSession.tsx:53-62`、`src/web/App.tsx:70-80`。

**最小修复：** 暴露初始化 pending/error/retry（或明确 session error 状态），守卫显示可行动错误与重试；区分会话匿名与网络/500，不能把错误直接视为登录失效。保留后台刷新失败时“上次已认证”与“当前校验失败”的可解释边界。

**验收：** session首次网络错误/500且自动重试耗尽，显示错误及按钮；恢复网络点重试可进入应用；匿名回登录，不无限转圈；已认证后的刷新失败不伪装成已确认退出。

**仍需用户决策：** 无。

## 8. 旧 mutation 离页后仍 navigate

**现状：部分路径成立，不能泛化到所有回调。** ConsumeConfirm 和库存 create/update/delete 使用 await mutateAsync 后直接 navigate，离页不取消 async continuation。AppShell 返回按钮和系统返回仍可离开。RecipeForm 使用 mutate 的每次调用 onSuccess；当前安装的 TanStack 在无监听器时不执行该类回调，不能将此页同等列为已证实卸载后跳转漏洞。

**证据：** `src/web/screens/consume/ConsumeConfirmScreen.tsx:169-171`；`src/web/screens/inventory/InventoryFormScreen.tsx:150-180`；`src/web/components/AppShell.tsx:31-35`；对照 `src/web/screens/recipes/RecipeFormScreen.tsx:55-59` 和 `node_modules/@tanstack/query-core/src/mutationObserver.ts:257-270` hasListeners 门槛。

**最小修复：** 在 async 完成后的页面副作用处校验仍为同一次页面/路由意图及会话，卸载或路由参数变化后禁止旧 navigate/本地提示；不能只靠禁用某个取消按钮，不能把中止HTTP理解为撤销服务端提交。全局数据失效仍需按当前会话安全执行。

**验收：** 延迟确认/新增/编辑/删除 → AppShell返回、浏览器返回或跳其他页面 → 放行旧响应，路径不被拉回；不离页成功照常跳转；401及退出后迟到成功也不抢导航。RecipeForm原有 mutate 回调用回归证实卸载不跳转，不做无依据重构。

**仍需用户决策：** 无。离页不应抢走当前导航，服务端已提交仍可在库存/历史看见结果。

## 9. 推荐选择回详情丢失

**现状：仍存在。** mode与selected为页面本地 state，详情导航卸载推荐页；返回重新挂载，selected=[]，mode仅从初始location.state读取，手动切换也未写入历史。查询缓存里即使有结果，也不能恢复选择。

**证据：** `src/web/screens/recommend/RecommendScreen.tsx:25-40`、`src/web/screens/recommend/RecommendScreen.tsx:73`、`src/web/screens/recommend/RecommendScreen.tsx:201-203`；`src/web/hooks/useRecommendations.ts:10-16`；`.trellis/spec/frontend/state-management.md` 明确用户预期返回保留的状态属于URL。

**最小修复：** mode和选中ingredientIds写URL search params，详情返回保留原URL；切换/勾选通常replace更新避免每次勾选污染返回栈；兼容首页现有state入口并规范化为URL。过滤不存在的食材id并给出合理反馈，不用localStorage。

**验收：** 手动选两项→详情→返回，模式/勾选/分区一致；刷新、直达URL、浏览器前进后退可恢复；临期模式正常，过期/删除id不破坏页面。

**仍需用户决策：** 无；模式/选择保留已有spec约束，滚动位置恢复不是本项最小范围。

## 10. mock 先菜谱后食材不重新解析

**现状：mock仍存在，live已经实时解析。** mock buildRecipe在创建/导入时固化ingredientId，且丢失独立的原料name；get原样返回，recommend依赖存下的id。之后新增食材/库存不会重新绑定该菜谱。live用原料name每次读取解析，不能把问题报成生产后端同样失效。

**证据：** `src/web/lib/mock.ts:189-193`、`src/web/lib/mock.ts:202-220`、`src/web/lib/mock.ts:250-268`、`src/web/lib/mock.ts:321-343`、`src/web/lib/mock.ts:402-406`、`src/web/lib/mock.ts:470-480`；对照 `src/server/modules/recipes/service.ts:60-87`、`src/server/modules/recommend/service.ts:90-100`。

**最小修复：** mock内部保存原始name等解析所需结构，list/get/recommend读取时用当前词表解析，避免从rawText猜name（rawText可与name不同）；尽量共用现有解析逻辑而不是再维护一套规则。返回新对象，不能就地改动缓存引用。

**验收：** 创建菜谱时无对应食材→新增食材/录入库存→再次list/get/recommend，详情映射/库存匹配/扣减默认项恢复；改名/删除词表后不残留旧id；rawText≠name案例正确，mock与live断言一致。

**仍需用户决策：** 无；mock/live一致为现有要求。

## 11. 零命中仍 partial 与“不足阈值”

**现状须拆开：**

1. **零命中仍partial：仍存在。** manual只以missingSelected是否为空决定full/partial，所有菜谱都map进入结果，未筛掉与所选主食材交集为空的菜谱；mock/live一致存在。expiring同样未筛掉没有任何库存匹配的菜谱。
2. **完整/部分分区：已实现。** 页面按matchKind稳定分区、完整在前、空组隐藏、数量与分隔线均有。
3. **“完整匹配不足几条才给部分匹配”的阈值：已被用户明确取消，不是未决项，不能再索要阈值，也不能改回旧规则。** partial响应字段当前表示是否存在partial，不是“不足”数量判断。旧“不够”文案仍在临期模式分支，不能误报为手动分区仍走旧阈值。

**证据：** `src/server/modules/recommend/service.ts:103-123`、`src/server/modules/recommend/service.ts:142-161`；`src/web/lib/mock.ts:482-509`、`src/web/lib/mock.ts:526-527`；`src/web/screens/recommend/RecommendScreen.tsx:43-62`、`src/web/screens/recommend/RecommendScreen.tsx:177-215`；`.trellis/tasks/10-14-m4-consumption/implement.md:67-74` 明确分区/不设阈值，且当时明确不修改零命中算法。

**最小修复：** manual只保留与所选主食材至少有一个命中的菜谱，再按既有full/partial规则分区；全零命中显示现有空态。mock/live同步。保留所有有效partial，不以完整匹配数裁掉/延迟出现partial。临期零库存命中是否排除应单独明确范围，不能借本项擅改既有临期布局；若仍保留该分支partial提示，改掉“不够”措辞，不引入阈值。

**验收：** 选择A+B时：A+B→full，只有A或B→partial，均不含→不进入这两个匹配分区；full很多时partial照常显示；无full时partial仍显示；全零命中为空；空分区/分隔线/组内顺序保持；mock/live同断言；临期行为按明确范围验收。

**仍需用户决策：** 仅剩“临期模式是否也排除完全无库存命中的菜谱”需要明确（建议排除，但应与手动模式分开记录）。manual正交集过滤是本旧缺陷的建议修复边界，无需再问任何数量阈值。若希望展示零命中兜底，必须另标成“其他菜谱”而非partial，这属于新增产品范围，不默认加入。

## 汇总

- 1、2、3、4、5、6、7、9仍有对应缺陷；8在mutateAsync后续导航路径成立，不能泛化；10是mock漂移，live读取已实时解析；11零命中过滤仍未做，但分区已实现、阈值已明确取消。
- 真正值得补充确认的产品策略：重复原料默认量如何处理、多批次默认如何分配、临期模式零命中是否排除。其余可依据现有PRD/spec设计修复，不应把技术实现细节全部抛给用户。
- 上述验收为未来修复的验证要求，本轮未执行，不把既有M4门禁记录冒充这些缺陷已经通过回归。
