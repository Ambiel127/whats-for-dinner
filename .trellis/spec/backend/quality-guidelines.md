# Quality Guidelines

> Code quality standards for backend development.

---

## Overview

The backend is small, single-user, and self-hosted. That does **not** lower the
bar — it moves it. There is no monitoring, no on-call, and no staging
environment. When something breaks in production, the only evidence is a log
line and a backup. Correctness of the inventory and event model therefore
matters more than feature velocity.

Tooling:

```bash
npm run typecheck    # tsc --noEmit — the real gate
npm run lint         # eslint, zero warnings
npm test             # vitest
docker compose config
```

`tsc --noEmit` matters because the bundler and the test runner do not
type-check. A green build can still ship type errors.

---

## Forbidden Patterns

| Forbidden | Why |
|---|---|
| `any` | Disables type checking for its whole expression |
| `as` on request/response/provider data | Unverified assertion; parse with the shared Zod schema instead |
| `!` non-null assertion on a DB row or payload | Turns a missing record into a crash deep in a template |
| Template-literal SQL (`\`... ${x} ...\``) | SQL injection, even for "safe" values |
| SQL outside `repository.ts` | Two places owning a query means one of them gets missed on a schema change |
| Business rules in a route handler | Not unit-testable without HTTP, and invisible to other callers |
| `db.transaction` inside a loop | Hides the real transaction boundary |
| Summing history to derive current stock | Breaks the moment a manual correction exists (`database-guidelines.md`) |
| Storing an OCR image, its base64, or OCR text | PRD violation, not a performance issue |
| Persisting a provider recipe body without a recorded licence | Storage is a licensed right (`design.md` §4.2) |
| A unit conversion between inventory and recipe units | Explicitly out of scope; show the recipe amount as reference only |
| `console.log` | Bypasses the request logger and redaction |
| `process.env.X` read at module scope | Bypasses `env.ts` validation; the app can boot misconfigured |
| Auto-retrying a mutation | A retried deduction can double-deduct |
| Polling / keep-alive timers | Defeats the sliding idle session rule (`design.md` §4.4) |
| Auto-deleting or hiding expired inventory | The PRD requires expired items to stay visible and recommendable |

---

## Required Patterns

- **Route handlers authenticate, parse, and delegate.** Nothing more.
- **Services own rules and transaction boundaries.** They are the unit of test.
- **Repositories own SQL** and map rows to `camelCase` DTOs.
- **One transaction per user intent.** Deduction writes quantities and its event
  together; a partial write must be impossible.
- **Outbound responses are validated** against the shared schema in
  development. A response that fails its own schema is a 500.
- **Errors are typed and thrown**, never returned as `{ ok: false }`.
- **External calls go through an adapter** implementing a local interface. The
  service never branches on a provider name.
- **Ids are generated server-side** (`crypto.randomUUID()`), never accepted from
  the client for a new entity.
- **Timestamps are generated server-side** in ISO 8601 UTC.
- **Clock and random sources are injectable** so tests can pin them:

```ts
type Deps = { now: () => Date; newId: () => string };
```

---

## Data-Integrity Rules to Test Explicitly

These are the invariants the product depends on. Each one gets a test:

| Invariant | Assertion |
|---|---|
| Deduction is atomic | A failure mid-way leaves every quantity unchanged and writes no event |
| Stock never goes negative | Deducting more than remains clamps to the remainder and records the applied amount |
| Undo restores exactly what moved | Undo adds back the *applied* quantity, not the requested one |
| Undo is non-destructive | The original event row still exists with status `undone`, and a reversing event exists |
| Double undo is a conflict | A second undo of the same event returns 409 and adds nothing back; undoing a reversing event returns 404 |
| Manual correction leaves history intact | Correcting a quantity writes no event and does not alter prior events |
| Zero quantity hides but does not delete | The item is absent from the list and still present with its history |
| Recently-cooked is derived | `applied` within 14 days counts; `undone` does not; the boundary at exactly 14 days is tested |
| No silent double deduction | Confirm requires a UUID `idempotencyKey`: same key and same payload returns the original event, including after undo; changed payload with that key is 409. Concurrent/reopened-connection retries write once. Distinct keys represent distinct intents. Mutations remain `retry: false` |
| Expired stock stays available | An item past its expiry date still appears and can still be recommended |
| Units are never converted | A recipe asking for `克` against stock in `个` produces a reference amount and no prefilled quantity |
| Session expiry slides on the wire, not only in the database | An authenticated request re-issues `wfd_session` with a fresh `Max-Age`; logout emits only the cleared cookie |

---

## Testing Requirements

Vitest. Two tiers, both required for a behaviour change:

**Unit — services and pure functions, against a temporary database.**

```ts
const db = openTestDb();   // a fresh file in os.tmpdir(), migrated, deleted after
const service = createConsumptionService(db, { now, newId });
```

- Never point a test at `DATA_DIR` or `BACKUP_DIR`; the test must not be able to
  touch a real volume. Use a temp directory and delete it in `afterEach`.
- Test the invariants above with explicit boundary values — expiry exactly at
  14 days, deduct exactly the remaining amount, undo an already-undone event.
- Pure functions (`field-parser.ts`, `ingredient-matching.ts`) get table-driven
  tests with real label strings, full-width digits, ambiguous dates, and
  `保质期 12个月` style durations that must **not** be parsed as a date.

**Integration — the HTTP surface, via `app.inject()`.**

- No port binding; Fastify's `inject` exercises routing, auth, parsing, and the
  error handler.
- Assert the error envelope shape for at least one case per code.
- Assert that an unauthenticated request to every `/api/*` route returns 401.
- Build the app through `createTestContext()` + `ctx.build({ now, newId })`, and
  `await ctx.cleanup()` in `afterEach`. **Pass the same `newId` into the module
  under test as into `build()`** — a second `idSeq()` makes the test's own
  fixture ids collide with the ones the service generates (`UNIQUE constraint
  failed`), which reads like a service bug but is a harness bug.
- **Send every key of the input schema.** A `z.string().nullable()` field
  rejects `undefined`; omitting `recipeId`/`recipeSource`/`recipeTitle` from a
  `POST /api/consumption` payload produces a 400 on `field: 'recipeSource'`,
  not the 404/422 the test was written to assert. When a payload-level 400
  shows up where the test expects a domain error, diff the payload against
  `src/shared/schemas.ts` before touching the service.
- Seed related rows through the owning module's write function
  (`writeRecipe()`, not a hand-written `INSERT INTO recipes`), so a schema
  change breaks in one place instead of in every test.

**Forbidden in tests:**

- Calling a real OCR or recipe provider. **Mock the adapter**, not the network.
- Uploading or reading a real label photo.
- Committing a fixture database.
- Sharing a database between test files (order-dependence makes failures
  unreproducible).

---

## Common Mistakes

### 1. Extending the session row without re-issuing the cookie

**Symptom**: A user who opens the app every single day is still logged out on
day 7. The server-side `sessions.expires_at` slides correctly, and an API test
that asserts `expiresAt` in the response body passes.

**Cause**: The browser deletes a cookie when its own `Max-Age` elapses,
regardless of what the server's session row says. Renewing only the database row
leaves the cookie's expiry frozen at login time, so the sliding window exists in
SQLite but not in the browser.

**Fix**: On every request that resolves to a valid session, re-issue the same
cookie with a fresh `Max-Age` via `sessionCookieOptions()`. Skip the re-issue on
`/api/auth/login` and `/api/auth/logout` — those routes write their own
`Set-Cookie`, and two headers for one cookie name make the outcome depend on
browser precedence.

**Prevention**: The test must assert the **response header**, not the body. A
body-only assertion cannot observe this bug — that is precisely how it shipped
past a green suite. Renewal stays inside a real authenticated request; never add
a timer, background job, or polling to keep a session alive.

### 2. Type-aware lint rules on untyped `.mjs` scripts

**Symptom**: `scripts/*.mjs` fails lint with `Unsafe call of a type that could
not be resolved` on plain Node calls like `mkdirSync(...)`.

**Cause**: Those files are outside every `tsconfig` project, so
`projectService` cannot resolve any type for them and every value degrades to
`any`. The `unsafe-*` rules then fire on correct code.

**Fix**: `eslint.config.js` lists them in `allowDefaultProject` and turns the
whole `@typescript-eslint/no-unsafe-*` group off for that glob. This is
scoped to `scripts/**/*.mjs`; the rules stay on for `src/**`.

---

## Code Review Checklist

- [ ] No `any`, no unsafe `as`, no `!` on data from the database or a payload
- [ ] SQL only in `repository.ts`, parameterised
- [ ] Rules only in `service.ts`; route handlers parse and delegate
- [ ] Each user intent is a single `db.transaction`
- [ ] Nothing derives current stock by replaying history
- [ ] No unit conversion between recipe and inventory units
- [ ] Expired items are neither hidden nor excluded from recommendations
- [ ] No image, base64, or OCR text reaches the database, disk, or a log
- [ ] No provider content is persisted without a documented licence
- [ ] `process.env` is read only in `env.ts`, through the Zod schema
- [ ] Mutations are not auto-retried; nothing polls
- [ ] Sliding session renewal re-issues the cookie, and its test asserts the response header
- [ ] Errors use the taxonomy; user-facing messages are zh-CN and actionable
- [ ] Tests use a temp database and a mocked adapter; none reach the network
- [ ] A schema change is a new migration file, never an edit to an applied one
- [ ] New tables and non-obvious columns carry a `--` comment in the migration,
      with the table description **between the table name and `(`**
      (`database-guidelines.md` → Schema Comments)
- [ ] Any new dependency is justified against the standard library
- [ ] A build-time generated artifact is committed, deterministic, and guarded
      by a non-empty assertion (`generated-assets.md`)


## Scenario: SHA-pinned single-instance deployment

### 1. Scope / Trigger
Changes to Actions, Compose, SSH deployment or image retention must preserve the
existing production identity. The implementation lives in `scripts/deploy.sh`;
operator procedures live in `DEPLOYMENT.md`, not in application services.

### 2. Signatures
- `scripts/deploy.sh <full-40-character-lowercase-git-sha>`.
- Restricted SSH entry accepts exactly that SHA, never arbitrary shell commands.
- Compose app image: `whats-for-dinner:${APP_IMAGE_TAG:-latest}`; automated
  releases explicitly use `git-<full-sha>` and an OCI revision label. Production
  builds pass `--build-arg DEBIAN_MIRROR=mirrors.tuna.tsinghua.edu.cn` to both
  Dockerfile stages; keep APT archive signature/hash validation enabled.

### 3. Contracts
- Actions gates checks before SSH; fetch/check the requested SHA under `flock`.
  Recheck main before stopping app; an obsolete queued SHA is skipped.
- Build and verify an SQLite-consistent backup before `stop app`, `rm -f app`,
  then `up --no-deps --no-build --pull never ... app`. Never recreate Caddy as
  part of normal app deployment or infer the Compose project from a release dir.
- Keep production env separate from source. Fix project `wfd-preview`; preserve
  its existing network, data/backup/certificate volumes and Caddy source snapshot.
  Switching `current` does not rebind a running Caddy file mount.
- Treat CLI output framing as a real boundary: Docker inspect appends LF after
  a Go template that may already end in LF. Capture mount output before sorting
  so Bash removes trailing newlines before an empty row can sort to the front.
  Still compare the exact named-volume/destination rows; do not filter arbitrary
  blank rows, deduplicate, skip validation or create replacement volumes.
- Register a version only after health/HTTPS checks. Before replacing an app,
  reconcile an unledgered current `whats-for-dinner:git-<SHA>` only when the app
  is healthy, its OCI revision and image ID match the running container, resource
  preflight passes, and trusted HTTPS `/` and `/api/health` return 200 while
  `/api/inventory` returns 401. Add it only to the in-memory candidate ledger;
  publish it after the new app passes all gates, ahead of older ledger entries.
  Any failed reconciliation check must stop replacement without changing the
  persistent ledger. Keep the latest three distinct successful app versions,
  including current and the initial baseline. Only targeted managed image tags
  may be retired; never auto-delete source snapshots, volumes, unrelated images
  or the last known-good version on failure.
- Docker does not guarantee `.Mounts` enumeration order. Compare normalized,
  complete mount rows deterministically while preserving duplicate and malformed
  rows as mismatches; do not rely on the order returned by `docker inspect`.
- Actions-to-VPS and VPS-to-GitHub use separate dedicated keys with strict host
  verification. Deployment logs must not expose env, private keys or cookies.

### 4. Validation & Error Matrix
| Condition | Required result |
|---|---|
| Invalid SHA / extra argument / invalid main object | Reject before build |
| Obsolete requested SHA | Skip without replacing app or registering success |
| Build or backup failure | Nonzero; old app and successful-version state intact |
| Startup or health failure | Nonzero; no success registration or history cleanup |
| Healthy same-SHA retry | No duplicate version; no-op requires live health proof |
| Retention cleanup failure | Warn separately; do not misreport a healthy app as down |

### 5. Good/Base/Bad Cases
- Base: build A, backup, stop/remove old app, start A, verify, register A.
- Good: fourth distinct success retires only the oldest managed image tag.
- Bad: `compose down -v`, global prune or deleting Caddy's old source snapshot
  to meet the app-image count destroys resources outside the release boundary.

### 6. Tests Required
Run `bash -n scripts/deploy.sh scripts/deploy.test.sh` and the isolated deployment
suite with fake commands/temp directories. Assert ordering, failures, stale and
concurrent requests, repeat SHA, four-to-three retention and malicious state.
Fake Docker must reproduce real CLI bytes, including template LF + CLI LF
(observed mount output: app 61 bytes, Caddy 71 bytes). This shape must pass the
full protocol; missing/extra/duplicate/wrong volumes, wrong destinations and
inspect failures must still reject before build/stop. Preserve embedded empty
rows as mismatches rather than masking them with a broad blank-line filter.
A real Actions run plus independent trusted HTTPS/401 checks and before/after
container/volume/data-count evidence are required before claiming rollout works.
Mock tests do not establish production SSH, certificates or database restoration.

### 7. Wrong vs Correct
- Wrong: `git pull main`, build `latest`, implicitly recreate all services.
- Correct: build the verified event SHA; replace app only after backup succeeds.
- Wrong: promise rollback by starting an older image against any newer schema.
- Correct: check schema compatibility first; image rollback is not DB rollback.

## Scenario: API authentication and login throttling

### 1. Scope / Trigger
Encoded routes need identical protection; failures must be bounded without
permanently locking the account or existing sessions.

### 2. Signatures
Root `preHandler` uses `req.routeOptions.url`. Public routes are exactly
`/api/health`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/session`.
`POST /api/auth/login` accepts LoginInputSchema and returns SessionResponse.
No env additions; credentials and TTL remain validated by env.ts.

### 3. Contracts
API catch-all is protected. Only matched login/logout manage their own cookies;
other valid-session requests renew browser Max-Age and DB expiry together.
Schema validation precedes credentials. Synchronous per-DB process-local queue
stores at most 10 failures in 600000 ms; entries expire at exact boundary. Success
clears, restart resets, rejected attempts never extend the window. No async gap
between threshold check, credentials and update. Forwarded headers do not partition
the window. Short account-wide denial is the accepted single-account tradeoff.

### 4. Validation & Error Matrix
| Condition | Result |
| --- | --- |
| Anonymous protected normal/encoded route | 401 envelope; no handler write/cookie |
| Malformed login | 400 validation_failed; no credential check/failure count |
| Wrong credentials before limit | 401 plus one failure |
| Full window | 429 rate_limited; Retry-After=max(1,ceil(remaining ms/1000)); no session/cookie |
| Unknown API, valid session | JSON 404, never SPA |

### 5. Good/Base/Bad Cases
Base: successful login creates one cookie. Good: encoded logout only clears the
incoming cookie. Bad: raw prefix check misses `/%61pi/...`.

### 6. Tests Required
`src/server/modules/auth/security.test.ts` enumerates protected routes, normal/
encoded reads/writes, handler spies and DB immutability; cover public cookie
exclusions, malformed paths, concurrent threshold, staggered exact expiry,
ceil Retry-After, forwarded spoofing, reset and existing sessions. Cookie expiry
assertions belong on response headers.

### 7. Wrong vs Correct
Wrong: authenticate from req.url in onRequest. Correct: matched route identity
in preHandler, including API catch-all.

## Restore regression gate
Process tests use temporary databases; see `database-guidelines.md` → Offline
restore validation and replacement. Docker absence is missing image validation.

## Scenario: Exact identity and recommendation ranking

### 1. Scope / Trigger
Overlapping food names must not create false inventory matches.

### 2. Signatures
`createIngredientResolver(db: Db): IngredientResolver`;
`resolve(rawName: string): Ingredient | null`;
`GET /api/recommend?mode=expiring|manual&ingredientIds=<id>` (repeat ids).
Response is RecommendResponseSchema; no new schema/env keys.

### 3. Contracts
Resolve normalized exact names then explicit aliases, never substring. Recipe
reads resolve current vocabulary without creating ingredients; mock retains import
names separately from rawText. Expiring requires positive-stock match; manual
requires selected overlap. Full manual means all selections occur, not all stock
exists. Full precedes partial, then earliest actual expiry ascending including
past, null last. Recently cooked never changes order; no threshold or historical
mapping rewrite. Explicit aliases belong to the backend vocabulary; mock has no
alias-management interface and must not invent fuzzy aliases.

### 4. Validation & Error Matrix
| Condition | Result |
| --- | --- |
| No exact/explicit alias | null; display missing, never infer identity |
| Zero stock match in expiring / zero selected overlap in manual | Exclude recipe |
| No results | Empty list with inventory/selection recovery |
| Some selected overlap | partial, even alongside many full results |

### 5. Good/Base/Bad Cases
Base: 牛奶 resolves 牛奶. Good: 牛奶巧克力 coexists; aliases stay explicit.
Bad: substring treats chocolate as milk stock.

### 6. Tests Required
Resolver tests cover both creation orders, normalization and aliases. Service/mock
recommend tests cover yesterday/today/future/null, batches, zero/full/partial,
expired inclusion and recent-marker stability. Mock import-before-stock resolves
list/get/recommend even when rawText differs from name.

### 7. Wrong vs Correct
Wrong: `name.includes(candidate)` or filter dates >=0. Correct: exact/alias
identity with all positive-stock expiry dates, including negative day offsets.
