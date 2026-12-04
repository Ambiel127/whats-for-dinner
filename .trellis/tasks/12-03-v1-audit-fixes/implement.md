# 执行计划与验证记录（已批准实施，in_progress）

## 协作与门禁

- [x] 用户已批准最终实施计划（主会话 m06296）；当前 task.json 为 `in_progress`。
- [x] F01–F22及补充静态缓存/依赖范围已逐项复审，当前状态见 findings.md。
- [x] 分批实施及独立复审记录保留在下文；本轮whole-task检查直接执行，无子代理递归。
- [x] 保留原有工作树/暂存区；本轮无staging/commit/push/deploy，不改workflow/deploy.sh，不碰真实数据或远程主机。

## 实施检查表

- [x] F01/F03/F08：匹配路由鉴权、原子撤销单位校验、有界失败窗口及HTTP/mock回归。
- [x] F04/F05/F22：共享应用schema验证、版本1–6隔离升级、WAL一致性快照、目标拒绝/锁所有权/失败保全进程级回归。
- [x] F02/F07：根数据忽略规则、最小restore launcher/runtime路径、非空种子构建及文件级回归；离线操作文档已更新。
- [ ] F02/F07：干净最终镜像构建及node用户list/check/临时卷恢复；Docker engine不可用，未执行。
- [x] F09–F12/F21：精确名/明确别名边界、严格日历写入与旧读取兼容、负到期权重/零命中过滤、mock动态解析回归。
- [x] F14–F17/F19/F20：同单位合并与多批分配、可清空数量、最新库存事实、单位重核、实扣反馈及迟到导航/URL保留回归。
- [x] F06/F13/F18：会话状态机、保留observer、代际/abort/清缓存、失败退出锁定、显式重试、离线不重放回归。
- [x] 静态缓存：真实临时目录200/304/HEAD、入口/PWA文件、假哈希fallback和API非HTML回归。
- [x] 生产及完整依赖前后审计、最小同major固定版本和lock同步；React/ReactDOM保留19.3.0，详见research/dependency-audit.md。
- [ ] 剩余生产2 moderate/完整4 moderate告警：glob/minimatch跨major/父依赖处理方案待单独批准；未加override、未豁免。
- [x] trellis-update-spec收口：跨层/基础设施七节契约、显式重试及历史规划措辞纠正。

## 最终门禁（最终依赖树；详细命令证据见下文依赖continuation）

- [x] `npm run typecheck`
- [x] `npm run lint`
- [x] `npm run build`，包含PWA产物和372条种子。
- [x] `npm test -- --project=server --maxWorkers=1`：15文件/269测试。
- [x] `npm test -- --project=web --maxWorkers=1`：16文件/111测试。
- [ ] `npm test -- --maxWorkers=1`：60秒尝试超时；240秒预算尝试退出1，worker错误3765269347；不标通过。
- [ ] 普通script-enabled `npm ci`：better-sqlite3缺MSVC C++ workload失败；ignore-scripts与现存binding测试不替代clean install。
- [ ] 支持的Node22补丁验证：本机22.22.1低于jsdom等四包要求22.22.2。
- [x] `git diff --check`：通过（CRLF归一化提示）。
- [x] `docker compose --env-file .env.example config --quiet`：先前批次静态配置通过，无镜像运行含义。
- [ ] `bash -n scripts/deploy.sh scripts/deploy.test.sh` / 隔离deployment suite：本任务记录无本轮完成证据；不改脚本，不复用旧发布结果。
- [ ] Docker干净构建、镜像内node用户恢复、临时卷种子初始化：engine不可用。
- [ ] 浏览器、iPhone/Android真机及可信HTTPS验收：未执行。
- [x] 全任务独立源码/证据审查与逐项文档收口；当前未发现新增范围内行为缺陷，以上阻塞继续开放。

## 收尾边界

任务不归档，保持 `in_progress`。major依赖、环境及设备验收仍未完成；提交需另获授权并使用commit skill，推main/发布须独立授权。下文为分批历史证据，旧测试总数与当时“后续批次未做”的陈述仅描述该批次时点，以本节及最后continuation为当前事实。

## Batch 1 implementation verification (local)

- Implemented only F01/F03/F08: matched-route preHandler auth plus protected API
  catch-all; immediate-transaction full undo unit/existence checks (including
  mock); synchronous bounded per-DB failure queue (10 / 600000 ms), unified 429
  Retry-After. No migrations, deployment scripts, workflow, credentials or real
  data touched. Existing planning/task.json changes preserved.
- Added security.test.ts normal/encoded read/write matrix, handler spy and byte
  comparison of DB snapshots; public endpoints, encoded logout cookie exclusion,
  malformed/unknown API; login shape validation, concurrent attempts, spoofed
  forwarded sources, exact cooldown/ceil boundaries, success reset and existing
  sessions. Added service/HTTP/mock cross-unit multi-line undo atomicity tests.
- `npm test -- src/server/modules/auth src/server/modules/consumption src/web/lib/mock-consumption.test.ts --maxWorkers=1`: 73 passed before the additional HTTP undo test.
- Final focused set (security, consumption service/HTTP, mock consumption): 60
  passed, including the additional HTTP undo test. Auth legacy suite was already
  included in the previous 73-pass run.
- `GOMAXPROCS=2 npm run typecheck`, `npm run lint`, `git diff --check`: passed.
  Initial runs hit Windows native allocation failures; final constrained runs
  passed. Snapshot equality uses Buffer.equals instead of deep object comparison.
- Remaining: independent batch review; other batches, full suite/build, real
  browser/device/HTTPS and deployment verification are not performed here.

## Batch 1 independent check evidence (local)

- Reviewed check.jsonl context, task artifacts, full app registration/auth plugin,
  login/session/cookie handling, consumption service/repository and mock undo,
  not only changed hunks. No batch-1 implementation defect or design-level
  blocker remains in the reviewed F01/F03/F08 scope.
- Closed coverage gaps in `src/server/modules/auth/security.test.ts` (still
  untracked, must explicitly include when committing): enumerate all 16 actual
  protected method/route registrations with `app.hasRoute` before normal/encoded
  anonymous injects, including parameterized PATCH/DELETE, import, history and
  undo. Responses are 401 without cookies; whole-DB snapshot unchanged.
- Added valid-incoming-cookie encoded-login checks: success writes one new
  cookie, wrong credentials and 429 write none; old session remains usable.
  Existing encoded public/logout, malformed/unknown paths and concurrent tests
  also pass. Auth decisions use matched route identity, not supplied URL text.
- Added staggered-window test: only the oldest failure expires at exactly
  600000 ms, admitting one attempt rather than resetting the whole window;
  rejected requests do not extend cooldown, Retry-After reaches 1 second,
  closing/reopening the app resets process-local state. Static inspection
  confirms the synchronous queue can never exceed 10 entries and has no async
  threshold/update gap. Existing tests cover 25 parallel attempts (10x401,
  15x429), schema rejection before service, success reset and existing sessions.
- Added repository-missing-target defensive undo regression in
  `src/server/modules/consumption/service.test.ts`: full DB byte snapshot stays
  unchanged on 409. Public deletion already prevents this state via FK/history
  checks, so the test injects a missing repository result rather than corrupting
  SQLite. Existing service/HTTP/mock multi-line unit conflicts and actual-amount,
  rollback, duplicate undo, history/idempotency regressions pass unchanged.
- Final command: `GOMAXPROCS=2 npm test -- src/server/modules/auth src/server/modules/consumption src/web/lib/mock-consumption.test.ts --maxWorkers=1`
  → **5 files / 78 tests passed** (23.28 s).
- `GOMAXPROCS=2 npm run typecheck` and `GOMAXPROCS=2 npm run lint` → passed.
  `git diff --check` → passed (only pre-existing CRLF normalization warnings).
- This check changed only the two above test files and appended this evidence.
  No product implementation, task state, deployment/workflow, staging, commit,
  remote environment or real data modified. Full-suite/build, later batches,
  browser/device/HTTPS/deployment checks remain outside this batch check.

## Batch 2 implementation verification (F04/F05/F07/F22, F02 regression)

- Updated backend database/quality/generated-assets specs before implementation.
- Added `src/server/db/validate.ts`: one shared read-only contract for integrity,
  foreign keys, immutable migrations 1–6, migration-derived structural checks,
  isolated forward upgrade and `verifyBackupFile` `{ ok, detail }` compatibility.
- Replaced restore implementation with compiled `src/server/db/restore.ts` and
  thin `scripts/restore.mjs`: real target-directory `.restore.lock` wx ownership,
  strict args, source/target entity and alias checks, UUID exclusive staging and
  preserved snapshots, SQLite `VACUUM INTO` WAL-consistent snapshots, offline
  force semantics, diagnostics and owned cleanup. Source is never migrated.
- Added process-level temp-database integration coverage for each source version
  1–6, malformed/empty/unrelated/future/foreign-key-invalid databases, source
  immutability, WAL, target refusal, aliases/sidecars/locks, failure artifacts,
  cross-process lock contention and F02/F07 runtime assets. 64 focused tests pass.
- Docker runtime copies only the restore launcher in addition to compiled dist;
  `DEPLOYMENT.md` documents stopped-writer/one-shot same-image operation and
  rollback artifacts. `scripts/deploy.sh` and `.github/workflows/deploy.yml`
  were not edited.
- `GOMAXPROCS=2 npm run typecheck`, `npm run lint`, `npm run build`,
  `GOMAXPROCS=2 npm test -- src/server/db/restore.test.ts
  src/server/modules/backup/backup.test.ts src/server/modules/auth/security.test.ts
  src/server/modules/consumption/service.test.ts --maxWorkers=1`, and
  `git diff --check` passed. Docker CLI is installed but the Linux engine is
  unavailable (`open //./pipe/dockerDesktopLinuxEngine: The system cannot find
  the file specified`); compose/image/volume validation remains unrun.
- Final full regression: `GOMAXPROCS=2 npm test -- --maxWorkers=1` passed
  **25 files / 334 tests**. This includes completed batch-1 and web regressions;
  it does not implement or accept batches 3/4.
- Clarification to Docker line above: `docker compose --env-file .env.example
  config --quiet` **passed** (static configuration only). Image build and isolated
  node-user list/check/temporary-volume restore remain blocked by the unavailable
  Docker engine. F02/F07 file-level regression and local nonempty seed build pass
  (372 recipes), but are not evidence of a clean runtime image exercise.
- Process fault injection is test-local Node fs interception, never a production
  CLI backdoor. Windows WAL preservation uses an abruptly exited temporary writer
  to retain committed WAL without violating the offline target requirement;
  source WAL snapshot is additionally exercised with a live read-only source.
- No commit, staging operation, push, remote/VPS access, credentials, production
  data or real-volume operation performed. Independent main-session review and
  Docker runtime exercise are still required.

## Batch 2 review-blocker and batch 3 frontend regression verification

- Hardened `src/server/db/validate.ts`: migration-derived validation now compares
  normalized `sqlite_master` table definitions in addition to PRAGMA structure,
  preserving CHECK clauses while stripping SQL comments, and rejects unexpected
  triggers/views. Added regressions that remove `inventory_items.quantity` CHECK,
  add a trigger or view, and verify source and pre-existing target bytes plus
  target contents remain unchanged on rejection. A historical schema rebuilt
  from migrations with table comments removed remains accepted.
- `src/server/db/restore.test.ts` + `src/server/modules/backup/backup.test.ts`:
  **53 tests passed**, covering valid migration versions 1–6, invalid schema and
  new CHECK/trigger/view cases, restore immutability/target behavior and backup
  verification.
- Batch 3 reviewed `src/web/screens/consume/ConsumeConfirmScreen.tsx`,
  `src/web/components/QuantityStepper.tsx`,
  `src/web/screens/inventory/InventoryFormScreen.tsx`, and
  `src/web/screens/recommend/RecommendScreen.tsx` with component regressions.
  The suite verifies fresh post-mount inventory initialization, user-entered
  quantity surviving refresh, changed stock/unit invalidation and explicit
  re-acknowledgement, clear/negative/excess quantity preventing submit, actual
  lower/zero quantities in the result, and no delayed-result navigation after
  leaving the confirmation or inventory form. Recommendation details return to
  the same URL-encoded manual mode and selected ingredient IDs.
- Focused UI results: `ConsumeConfirmScreen.test.tsx` **9 passed**,
  `RecommendScreen.test.tsx` **9 passed**, `web.test.tsx` **16 passed**.
  An initial combined worker run exhausted Windows native memory; running each
  focused file serially with `GOMAXPROCS=1 NODE_OPTIONS=--max-old-space-size=2048`
  succeeded.
- `GOMAXPROCS=1 NODE_OPTIONS=--max-old-space-size=2048 npm run typecheck`,
  `npm run lint`, `npm test -- --maxWorkers=1` (**27 files / 357 tests**),
  `npm run build` (372 recipe seed), `docker compose --env-file .env.example
  config --quiet`, and `git diff --check` passed. Docker compose configuration
  is static validation only; Docker engine/image/runtime restore exercise,
  browser/device/HTTPS and deployment checks remain unperformed.
- Full-suite first pass exposed two test expectation issues, not product defects:
  a recent-cooking HTTP fixture passed inventory IDs instead of ingredient IDs,
  and a date-write test compared full SQLite serialization including internal
  write metadata. Tests now assert with the correct ingredient IDs and compare
  business rows; both affected suites pass (consumption **29**, inventory **16**).
- No product changes to `scripts/deploy.sh` or `.github/workflows/deploy.yml`;
  no commits, staging, pushes, remote access, real data, or production volume
  operations. Batch 4 and independent main-session review are outstanding.

## Batch 2+3 independent review evidence (local)

- Independently reviewed complete `src/server/db/validate.ts`, `restore.ts`,
  `restore.test.ts`, backup service, CLI launcher, Dockerfile and deployment
  procedure, plus full confirmation/allocation/quantity, inventory edit and
  recommendation screen implementations and their regressions. Validation
  checks integrity/FKs, exact migration name/version prefix 1–6, migration-derived
  PRAGMA structure and normalized table definitions (including CHECKs), and
  rejects extra triggers/views. Tests cover each valid historical version,
  malformed/future/foreign-key-invalid schemas, CHECK removal, extra objects,
  WAL snapshots, target refusal, aliases, failures and cross-process locking.
- Fixed restore lock ownership: `src/server/db/restore.ts` now compares the
  open lock descriptor identity with the current lock path before unlinking;
  `src/server/db/restore.test.ts` proves a replacement owner's lock survives.
  This closes a race where an unlinked/replaced lock could otherwise be removed
  by the original process on exit.
- Fixed route-intent freshness: `src/web/App.tsx` keys the confirmation screen by
  recipe id, so changing `/recipes/:id/consume` in-place remounts its draft and
  creates a new idempotency intent. Added `ConsumeConfirmScreen.test.tsx`
  regression verifying the new recipe's rows replace the old recipe's rows.
- Review confirmed quantity clearing/invalid input blocks submission, inventory
  facts refresh without overwriting the user's draft, unit changes require
  re-acknowledgement, actual clamped amounts and zero lines are reported, late
  mutation completion does not navigate from confirmation/inventory forms, and
  recommendation URL mode/selection survive detail back-navigation. No other
  source-level blocker found in the reviewed batch2/3 scope.
- Focused restore + confirmation tests: **2 files / 50 tests passed**. Final
  `GOMAXPROCS=1 NODE_OPTIONS=--max-old-space-size=2048 npm test -- --maxWorkers=1`:
  **27 files / 359 tests passed**. Typecheck, lint, build (372 recipe seed),
  `docker compose --env-file .env.example config --quiet`, and `git diff --check`
  passed.
- Docker daemon check failed: `open //./pipe/dockerDesktopLinuxEngine: The
  system cannot find the file specified.` Thus the image build and isolated
  node-user restore/volume exercise remain unverified; compose config is static
  only. No browser/device/HTTPS/deployment validation was performed. No batch4,
  workflow/deploy script, staging, commit, remote host, credentials, production
  data or real volume was touched.


## Batch 4 independent session/static review evidence (local)

- Loaded check.jsonl, all referenced specs/research, PRD/design/implement and
  inspected the complete session provider, client/index generation wrapper, HTTP
  adapter, query defaults, all six protected read hooks, route guards, mutation
  hooks/screen callbacks, static hosting and their regressions. This review is
  authorized by the current delegated review request; older planning wording
  above is historical. No child agent was spawned.
- Fixed session lookup lifecycle: login/logout/current 401 disable automatic
  lookup without removing its observer. Invalidating queries while locally
  locked cannot unlock the page. Merely deriving enabled from status proved
  insufficient: re-enabling on anonymous caused a stale session refetch after
  logout. The lookup latch stays disabled through authentication transitions;
  explicit retrySession still uses refetch. Six protected read hooks now require
  authenticated status, including when a consumer remains mounted while locked.
- Fixed paused retry recovery: all session-derived reads and query defaults now
  use retry:false. TanStack retryer can pause on focus even with networkMode
  always/refetchOnWindowFocus:false; a retry predicate is evaluated before its
  delay and cannot prevent that later pause. Explicit user retry preserves the
  no-background-renewal rule. Updated state-management/hook specs before applying
  the retry policy; mutations remain retry:false/networkMode:always.
- Fixed offline attempts at the shared guarded API boundary: reject before
  invoking mock/live adapters, so mock writes cannot succeed offline and neither
  adapter queues replay. Current mock 401s now use the same generation-aware
  unauthorized notification as HTTP; login credential failures are excluded.
- Fixed HTTP 401 signaling before response-body parsing: even a non-JSON proxy
  body invalidates the current session, while an obsolete generation cannot
  invalidate a new login. Existing generation wrappers reject obsolete mutation
  successes before hook invalidation and per-call navigation/success callbacks.
- Fixed static bare /api fallback (JSON 404, never HTML). Reviewed real-temp-dir
  cache tests: successful hashed file 200/304 immutable, unhashed files, index,
  manifest, sw/registerSW and HEAD revalidate; hash-shaped missing SPA fallback
  is no-cache; POST/error and API responses never become immutable HTML.
- Added src/web/hooks/session-boundary.test.tsx using the real HTTP adapter and
  guard, actual provider/read/write hooks and stubbed fetch (no network). Tests
  cover old mutation success/401 after relogin without callbacks or invalidation,
  current protected 401 cache clearing, HTTP AbortSignal cancellation, late read
  suppression, retained session observer, and invalidation/focus/reconnect while
  mounted and locked. Extended App/client/http/static tests for unfocused failed
  reads, offline adapter suppression, non-JSON 401 and conditional static caching.
- Final verification with GOMAXPROCS=1 and
  NODE_OPTIONS=--max-old-space-size=2048:
  - npm test -- --project=web --maxWorkers=1: **16 files / 111 tests passed**
    (51.61 s), after all source/test changes.
  - npm test -- src/web/hooks/session-boundary.test.tsx
    src/web/lib/client.test.ts src/web/lib/http.test.ts src/web/App.test.ts
    src/server/static.test.ts --maxWorkers=1: **5 files / 25 tests passed**
    (14.44 s), including **7 static tests**.
  - npm run typecheck, npm run lint, npm run build and git diff --check passed.
    Build contains 372 recipe seed records and generates the PWA assets.
    diff check prints CRLF normalization warnings only.
- Verification limitation: combined full-suite and server-project attempts hit
  the tool's 60-second execution limit without a final result; a background
  server attempt likewise produced no completed summary (its recorded process
  was no longer present at cleanup). A server attempt excluding restore also
  timed out. None count as a pass, and the prior reported 372-test result is not
  reused as evidence for this review. Static backend changes have focused green
  coverage; a completed full server/full-suite run remains outstanding.
- No remaining source defect found within the reviewed batch-4 boundary. Full
  server verification, dependency/network audit, image/runtime restore, real
  browser/device and production HTTPS remain unverified by this check. No
  dependency, workflow/deploy.sh, real data, remote host, staging, commit, push
  or deployment was changed/performed. Files changed by this review are limited
  to App.tsx, six read hooks, useSession.tsx, lib/client.ts and http.ts, static.ts,
  their listed tests, frontend state/hook specs and this evidence append.

## Dependency continuation and sequential regression evidence (2026-12-03)

- Current delegated request authorizes completing the dependency work; older
  planning-only wording above is historical. Read task context, applicable specs,
  research and existing changes first. Used trellis-before-dev, web-access and
  trellis-check directly; no children, staging, commit, push, remote/VPS access,
  production data, workflow or deploy.sh changes.
- Restored React and ReactDOM from the previous agent's unnecessary 19.3.1 to
  original fixed 19.3.0, in manifest, lock and installed tree. Before writing,
  verified router 8.5.3 accepts both >=19.2.7 and react-dom 19.3.0 accepts React
  ^19.3.0; official registry metadata agrees. The React-only ignore-scripts
  install changed two packages. Final full npm ls exits 0 with no invalid peers;
  explicit manifest-lock and installed React/router consistency checks pass.
- Retained the previous agent's same-major security updates: router 8.5.3,
  eslint 10.16.0, typescript-eslint 8.73.0 and necessary transitive resolutions.
  No audit fix, forced major override, new dependency or compiler consolidation.
- Added `research/dependency-audit.md`: baseline HEAD
  23af79a543b51827a05c1e4261005b15a4fc12d3 versus final lock, exact installed
  versions, advisory IDs/ranges, production/build paths, remaining constraints,
  Node/native-install limits and command evidence. Baseline files were extracted
  into a temp directory without installation; current/baseline official-registry
  full and production audits confirm the handoff counts. Audit exit 1 means
  vulnerabilities, not transport failure. Direct GitHub advisory HTML confirmed
  glob/minimatch fixed boundaries; GitHub API returned 403 and was not used as
  evidence of advisory content.
- Audit before: production 4 (1 high / 3 moderate); all 18 (1 critical / 2 high /
  14 moderate / 1 low). After React rollback: production 2 moderate; all 4
  moderate. Critical/high findings removed; the security item remains BLOCKED.
- Remaining production chain is @fastify/static 10.1.6 -> glob 13.0.7 ->
  minimatch 10.2.6; build chain is vite-plugin-pwa 2.0.0 -> workbox-build 7.4.1
  -> glob 11.1.0 -> minimatch 10.2.6. Patched glob 14.0.6/minimatch 11.0.10 are
  outside parent major ranges. Complete audit suggests PWA 1.1.0, a major
  downgrade, not an authorized safe update. No waiver or override: requires
  main-session/user decision on a major/parent-resolution plan.
- Local Node 22.22.1 is below jsdom 30.1.2 and three related packages' declared
  ^22.22.2 engine minimum; EBADENGINE reproduced. Retain this compatibility
  limitation even though tests run. No host runtime change.
- Inspected previous npm logs before rotation: ordinary npm ci failed in native
  better-sqlite3 node-gyp build with `Could not find any Visual Studio installation
  to use` (Desktop development with C++ workload missing); the later npm ci
  --ignore-scripts succeeded. Neither skipping scripts nor this continuation's
  successful existing-binding in-memory SELECT proves a fresh native install.
  The full server tests below also exercise the existing native binding, not a
  clean Windows rebuild. Ordinary clean ci was not rerun or marked passed.
- All verification commands ran sequentially with GOMAXPROCS=2 and
  NODE_OPTIONS=--max-old-space-size=2048:
  - npm run typecheck: passed.
  - npm run lint: passed.
  - npm test -- --maxWorkers=1: first attempt timed out after exactly 60 s with
    no final summary. Second attempt with a 240 s tool budget exited 1 after
    reported 79.23 s: `[vitest-pool]: Worker forks emitted error.`, server worker
    exit 3765269347; incomplete summary 16 passed files / 129 passed tests.
    Neither attempt is a pass; native failure root cause is not established.
  - npm run build: passed, including PWA assets and 372 recipe seed records.
  - Focused consumption HTTP: 29 passed (12.61 s).
  - npm test -- --project=server --maxWorkers=1: all 15 files / 269 tests
    passed (84.56 s).
  - npm test -- --project=web --maxWorkers=1: all 16 files / 111 tests passed
    (52.08 s).
  - git diff --check: passed, existing CRLF normalization warnings only.
- Serial project verification covers all 31 configured files / 380 tests and
  closes the previous missing completed-server-run evidence. It does not erase
  the failed combined invocation. No test/config edits to hide the failure.
  Outstanding: unresolved dependency majors, supported-Node/fresh native clean
  install, combined invocation stability, Docker image/runtime restore,
  browser/device and production HTTPS acceptance. No completion or release
  approval is inferred from these local checks.

## Final whole-task independent review and documentation closure (local)

- Direct check agent review, no child agents. Loaded check.jsonl, curated specs,
  PRD/design/implement, findings, both planning research reports and dependency
  audit. Inspected complete relevant implementations for matched-route auth,
  bounded synchronous throttling, atomic undo, shared schema validation/restore,
  static hosting, exact identity/ranking, mock dynamic recipe mapping, calendar
  schemas, session guard/provider/HTTP/query defaults, confirmation allocation,
  quantity input, inventory form and recommendation URL lifecycle, plus regression
  evidence. Existing migration and deployment ownership boundaries preserved.
- Fixed one remaining accessibility gap: QuantityStepper input and the new
  current-unit acknowledgement button lacked a guaranteed 44px minimum height.
  Added only min-h-touch in those two source files, using theme.css's existing
  44px token. No logic, dependencies or API contracts changed by this fix.
- Reconciled PRD/design approval and in_progress status, replaced outdated top
  execution checklists with actual implementation/gates, retained dated batch
  evidence as historical. Findings now maps each F01–F22 to current behavior and
  code/test evidence. F02/F07 distinguish local file/build regressions from pending
  clean image/node-user temporary-volume restore acceptance.
- Applied trellis-update-spec: seven-section executable contracts for auth,
  undo, restore, static/runtime assets, matching/ranking, confirmation, session
  lifecycle and calendar writes. Removed contradictory optimistic deduction and
  automatic recovery wording; kept reasons for generation/abort/cache protections,
  disabled paused retries, offline restore and legacy read compatibility.
- Verification after the two CSS class additions:
  `GOMAXPROCS=2 NODE_OPTIONS=--max-old-space-size=2048 npm test -- --project=web src/web/screens/consume/ConsumeConfirmScreen.test.tsx src/web/screens/consume/consume-utils.test.ts --maxWorkers=1`
  passed **2 files / 16 tests** (8.08s).
  ESLint on both changed source files and git diff --check passed.
  Document assertions check 22 unique F rows, existing evidence paths/line bounds,
  all ten Scenario blocks' seven sections, manifest/lock parity and in_progress.
- Did not repeat full gates for two class additions and documentation. The prior
  final-dependency typecheck/lint/build and separate server269/web111 are evidence
  for the earlier tree; the focused16/lint above cover this final small UI patch.
  The failed combined worker command remains failed, not converted to a pass.
- Remaining blockers: production2/all4 moderate dependency findings requiring
  separately approved parent/major resolution; Node22.22.1 engine mismatch; ordinary
  npm ci native MSVC failure; combined invocation stability; Docker final image/
  node-user restore; real browser/iPhone/Android/HTTPS acceptance. No remaining
  source-level behavior defect identified in reviewed scope; task completion and
  release remain blocked. No network, major upgrades, staging, commits, push,
  deploy, workflow/deploy.sh edits, remote host, real data or real volumes used.
  task.json remains in_progress, completedAt null; task is not archived.


## User-authorized release attempt (2026-12-03)

- User explicitly deferred remaining dependency, environment and manual acceptance items and authorized commit, push and the existing automatic deployment pipeline. This supersedes historical restrictions for this release attempt.
- Outstanding findings stay deferred, not passed; task stays in_progress.
- Existing main-push workflow runs quality gates, deployment protocol tests, exact-SHA deployment and public HTTPS checks.
