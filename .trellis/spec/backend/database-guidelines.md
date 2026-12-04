# Database Guidelines

> SQLite schema, migrations, transactions, and the inventory event model.

---

## Overview

**SQLite via `better-sqlite3`, hand-written SQL, versioned migrations.** No ORM.

Rationale: the schema is small, but the semantics are exact — current state and
history are deliberately separate, and the transaction that couples them is the
most important invariant in the product. An ORM's lazy-loading and unit-of-work
abstractions make that boundary harder to see, not easier. See `design.md` §4.1.

`better-sqlite3` is synchronous. That is a feature here: a single-user,
single-process app at this write rate does not need async I/O, and synchronous
calls mean there is no interleaving between two statements of one transaction.

---

## Connection Setup

Pragmas are applied once, at connection open, in `db/connection.ts`:

```ts
const db = new Database(env.DATA_DIR + '/app.db');
db.pragma('journal_mode = WAL');   // concurrent readers, one writer
db.pragma('foreign_keys = ON');    // SQLite defaults this OFF — must be explicit
db.pragma('busy_timeout = 5000');  // wait for a lock instead of failing instantly
db.pragma('synchronous = NORMAL'); // safe with WAL, much faster than FULL
```

`foreign_keys = ON` is mandatory. SQLite silently accepts orphaned rows
otherwise, and the history tables depend on referential integrity.

---

## The Core Schema

```sql
-- 001_init.sql

CREATE TABLE schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  TEXT NOT NULL
);

-- 002_inventory.sql
CREATE TABLE ingredients (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  default_unit  TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE ingredient_aliases (
  alias         TEXT PRIMARY KEY,
  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE
);

-- One row per physical item/batch. Never merged across batches.
CREATE TABLE inventory_items (
  id              TEXT PRIMARY KEY,
  display_name    TEXT NOT NULL,
  ingredient_id   TEXT REFERENCES ingredients(id) ON DELETE SET NULL,
  quantity        REAL NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit            TEXT NOT NULL,
  production_date TEXT,                 -- ISO date, optional
  expiry_date     TEXT,                 -- ISO date, optional
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_inventory_expiry ON inventory_items(expiry_date);
CREATE INDEX idx_inventory_ingredient ON inventory_items(ingredient_id);

-- 003_consumption.sql
CREATE TABLE consumption_events (
  id               TEXT PRIMARY KEY,
  recipe_id        TEXT,                -- nullable: an item may be deducted outside a recipe
  recipe_source    TEXT,                -- provider key, for display without storing content
  recipe_title     TEXT,
  status           TEXT NOT NULL CHECK (status IN ('applied', 'undone')),
  reverses_event_id TEXT REFERENCES consumption_events(id),
  occurred_at      TEXT NOT NULL
);

CREATE TABLE consumption_event_items (
  event_id          TEXT NOT NULL REFERENCES consumption_events(id) ON DELETE CASCADE,
  inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
  quantity          REAL NOT NULL,      -- positive magnitude; the event's sign conveys direction
  unit              TEXT NOT NULL,
  PRIMARY KEY (event_id, inventory_item_id)
);

CREATE INDEX idx_consumption_occurred ON consumption_events(occurred_at);
```

Notes on the design:

- **`quantity REAL`, not INTEGER.** "Approximate quantity" and a free-text unit
  (`盒`, `500g`) mean half-units are real. Exactness is explicitly not a goal.
- **`CHECK (quantity >= 0)`.** Stock is never negative. A deduction larger than
  the remainder is clamped by the service, not silently accepted by the
  database.
- **History rows are never deleted.** `consumption_event_items` has no
  `ON DELETE CASCADE` to `inventory_items`: deleting a never-consumed
  mis-entry is allowed, deleting one with history is not.
- **No total quantity is stored on an event.** Current stock lives only in
  `inventory_items.quantity`.

### Schema Comments

SQLite has no `COMMENT ON` syntax, but it preserves `--` comments that sit
*inside* a `CREATE TABLE` statement verbatim in `sqlite_master.sql`. DBeaver,
DB Browser, and the `sqlite3` CLI all read that text, so a comment written in
the migration is the comment a developer sees in their tooling.

**Position is load-bearing — a comment outside the statement is silently
dropped.** The migration runner executes the file text, but SQLite stores only
the `CREATE TABLE` statement itself. A comment on the line *above*
`CREATE TABLE` never reaches `sqlite_master`:

```sql
-- ❌ 丢失：这行在语句之外，不会进 sqlite_master
CREATE TABLE inventory_items (
```

The table description belongs **between the table name and the opening
parenthesis**:

```sql
CREATE TABLE inventory_items
  -- 一件实际商品/批次一行，绝不跨批次合并。
  -- 数量为零时保留记录、从当前库存列表隐藏；有历史关联时不可物理删除。
(
  id              TEXT PRIMARY KEY,
  -- 用户看到的那一行商品名，原样保留（含品牌、包装规格等噪声）
  display_name    TEXT NOT NULL,
  -- 规范化食材关联。null = 未匹配（M3 表现为「缺少食材」）。
  -- 删食材时置空，不级联删除库存。
  ingredient_id   TEXT REFERENCES ingredients(id) ON DELETE SET NULL,
  ...
);
```

Do not put the table description as the first line *inside* the parentheses:
SQLite stores it, but tooling reads it as a comment on the first column.

**Every table, and every column whose meaning is not obvious from its name,
carries a comment in the migration file.** This is a requirement, not a nicety:
the schema is the only place the product's semantics are written down in
machine-adjacent form, and the person reading it in DBeaver has no other
context.

- **Table comment**: what one row represents, and the one invariant that is
  easy to get wrong (e.g. "one row per physical item/batch, never merged").
- **Column comment**: only where the name is not enough — what `NULL` means, the
  unit, the ISO format, why an FK is nullable, or why a `CASCADE` is absent.
- Keep them short enough to read in a narrow tool panel. A comment that repeats
  the column name (`-- the id`) is noise; a comment that records a decision
  (`-- 注意：没有 ON DELETE CASCADE——有历史的商品不允许删除`) is the point.

**A database migrated before the comment was added does not pick it up.** The
migration is recorded as applied and never re-runs, so the new comment exists
only in the repository until the database is refreshed. To rewrite an existing
database in place:

```bash
node --experimental-sqlite scripts/sync-schema-comments.mjs   # 备份 + 重写 sqlite_master + integrity_check
```

That script uses `node:sqlite` rather than `better-sqlite3` on purpose: the
latter enables SQLite's defensive mode, under which `sqlite_master` cannot be
modified at all. Do not reach for `writable_schema` in application code — it is
a maintenance-script-only escape hatch, and it must always be paired with a
backup and an `integrity_check`.

### "Recently cooked"

Derived, not a table. A recipe is "recently cooked" while a non-undone
`consumption_events` row for it exists with `occurred_at > now - 14 days`.
Undoing an event flips its `status` to `'undone'` and inserts a reversing event;
the original row stays, which is why the derivation filters on status.

```sql
SELECT recipe_id, MAX(occurred_at) AS last_cooked_at
FROM consumption_events
WHERE status = 'applied'
  AND recipe_id IS NOT NULL
  AND occurred_at > ?
GROUP BY recipe_id;
```

### Recipe storage

`recipes` may hold **only** locally authored or licence-cleared content. There
is no column set for provider payloads, and the adapter must not persist a
provider response body. Provider-backed recipes are resolved per request and
returned to the client; the concurrency of the storage right is a launch gate,
not a schema decision (`design.md` §4.2, `research/recipe-api-rights.md`).

If a provider's terms permit storing only an id/title/url, that is a separate,
explicitly reviewed migration — not a schema left open "just in case".

---

## Query Patterns

**Always parameterise.** Template literals into SQL are forbidden, including
for values that "can't be user input".

```ts
// good
const stmt = db.prepare(
  'SELECT * FROM inventory_items WHERE quantity > 0 ORDER BY expiry_date IS NULL, expiry_date',
);

// forbidden
db.exec(`SELECT * FROM inventory_items WHERE unit = '${unit}'`);
```

**Hide zero-quantity items in the query, not in the caller.** The list endpoint
filters `quantity > 0`; the history endpoints do not. Keeping that rule in SQL
means no caller can forget it.

**Sort nulls last explicitly.** `ORDER BY expiry_date IS NULL, expiry_date`
puts undated items after dated ones. SQLite sorts `NULL` first by default,
which would put every undated item at the top of an "expiring soon" list.

**Return DTO-shaped rows.** The repository maps `snake_case` columns to the
`camelCase` DTO. Nothing above the repository sees a column name:

```ts
function toInventoryItem(row: InventoryRow): InventoryItem {
  return {
    id: row.id,
    displayName: row.display_name,
    ingredientId: row.ingredient_id,
    quantity: row.quantity,
    unit: row.unit,
    productionDate: row.production_date,
    expiryDate: row.expiry_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
```

**No N+1 in a loop.** For a list with children (e.g. an event and its items),
use one query with an `IN (...)` clause, or a single join, and group in JS.

---

## Migrations

- Files live in `db/migrations/`, named `NNN_description.sql`, applied in
  numeric order.
- `migrate.ts` runs on boot, reads `schema_migrations`, and applies anything
  newer inside a transaction per file.
- **An applied migration is immutable.** A typo is fixed by adding `NNN+1_fix.sql`,
  never by editing history — production has already run the old one.
  - **Pre-launch exception (expires at the first production deploy).** Before
    v1.0 ships there is no production database, so editing an unshipped
    migration and resetting the local dev database is allowed, and is cheaper
    than shipping a fix-up file for a schema nobody has. M2 did exactly this:
    `002_inventory.sql` gained `idx_inventory_ingredient` in place. The
    exception ends the moment a real deployment exists — after that the rule
    above is absolute.
- Migrations are forward-only. There is no down-migration; recovery is
  "restore the backup". This is deliberate: a down-migration that drops a column
  destroys the history the product promises to keep.
- Schema changes that could lose data must be called out in the PR description
  and require a fresh verified backup first.
- Never `DROP` a table or column that holds history. Add columns as nullable, or
  with a default; the old code path must keep working until the new one ships.
- **Every new table and non-obvious column ships with a `--` comment in the same
  migration file** (see "Schema Comments" above). A table without a comment is
  an incomplete migration, the same way a table without an index on its FK is.
  The table description goes **between the table name and `(`** — anywhere else
  and SQLite drops it.

Journal mode is WAL, so the database file is `app.db` plus `app.db-wal` and
`app.db-shm`. **All three must live on the persistent volume**, and any
file-level copy of a live database must use the SQLite backup API — copying
just `app.db` while WAL is open yields a corrupt snapshot.

---

## Transactions

The transaction boundary belongs to the **service**, not the repository. A
repository function is one unit of work; a service composes several into one
atomic operation.

```ts
// modules/consumption/service.ts
export function confirm(input: ConsumptionInput, now: Date) {
  return db.transaction(() => {
    for (const line of input.items) {
      const item = inventoryRepository.getById(line.inventoryItemId);
      if (!item) throw new NotFoundError('inventory_item', line.inventoryItemId);
      // Clamp: stock is never negative, and the record reflects what actually changed.
      const applied = Math.min(line.quantity, item.quantity);
      inventoryRepository.setQuantity(item.id, item.quantity - applied, now);
      // (the applied amount, not the requested amount, is what the event records)
    }
    const event = consumptionRepository.insertEvent(input, 'applied', now);
    return consumptionRepository.insertItems(event.id, appliedLines);
  })();
}
```

Rules:

1. **One transaction per user intent.** A deduction is one transaction covering
   every item plus the event. A partial write is worse than a failed write.
2. **Use `db.transaction(fn)` from `better-sqlite3`**, which rolls back on a
   thrown error. Do not hand-roll `BEGIN`/`COMMIT` in application code.
3. **Never start a transaction inside a loop.** Nesting is not needed;
   `better-sqlite3` composes them into savepoints, which hides the real
   boundary.
4. **Undo is a new transaction**, not a compensation inside the original.
5. **Manual correction is a plain `UPDATE`** with no event row. This is a PRD
   requirement, not an oversight: corrections fix the current state and must not
   rewrite history (`design.md` §4.1 invariant 1).

---

## Backup

- Use the SQLite online backup API (`db.backup()`), or `VACUUM INTO`, never a
  filesystem copy of a live WAL database.
- Write to the `/backups` volume, not `/data` — a corrupt or full data volume
  must not be able to take the backups with it.
- Keep the most recent 3 successes; delete older ones only after the new one is
  written and verified.
- A backup is not considered good until a restore has been exercised. The
  startup check opens the newest backup read-only and runs
  `PRAGMA integrity_check`.

```ts
await db.backup(`${env.BACKUP_DIR}/app-${stamp}.db`);
db.prepare('PRAGMA integrity_check').get();  // on the restored copy, not the live one
```

---

## Naming Conventions

| Object | Rule | Example |
|---|---|---|
| Table | plural snake_case | `consumption_event_items` |
| Column | snake_case | `expiry_date` |
| Primary key | `id` | `id` |
| Foreign key | `<singular>_id` | `inventory_item_id` |
| Timestamp column | `<verb>_at`, ISO 8601 UTC text | `created_at`, `occurred_at` |
| Calendar date column | `<noun>_date`, `YYYY-MM-DD` | `expiry_date` |
| Index | `idx_<table>_<cols>` | `idx_inventory_expiry` |
| Check constraint | inline, unnamed | `CHECK (quantity >= 0)` |

Timestamps are ISO 8601 UTC strings. Dates are `YYYY-MM-DD` strings. SQLite has
no date type; storing text in these two fixed formats keeps ordering and
comparison correct without a conversion layer.

---

## Common Mistakes

1. **Forgetting `PRAGMA foreign_keys = ON`.** SQLite disables FK enforcement by
   default, so a missing pragma turns every `REFERENCES` clause into
   documentation.
2. **Editing an applied migration.** The local database "works" because it
   never ran the edited version in a clean state; production is already past it.
3. **Computing stock by summing history.** The moment a manual correction
   exists, a replay produces a different number than the current state.
   `inventory_items.quantity` is the truth.
4. **Deleting an event to undo it.** It destroys history and silently changes
   "recently cooked". Undo inserts a reversing event and flips the status.
5. **`ORDER BY expiry_date`.** Nulls sort first in SQLite, putting undated items
   at the top of an expiration list. Use `expiry_date IS NULL, expiry_date`.
6. **`Math.max(line.quantity, item.quantity)` style clamping without recording
   what actually applied.** The event must record the amount that really moved,
   or undo restores the wrong quantity.
7. **Copying `app.db` for a backup while WAL is active.** Use `db.backup()`.
8. **Putting `-wal` and `-shm` outside the persistent volume.** WAL mode is
   broken and data is lost on restart.
9. **Storing a provider's recipe text "temporarily".** There is no temporary
   storage that is exempt from the storage right.
10. **Opening a second `Database` handle to the same file.** Two writers, two
    caches, and lock contention; inject the one connection.
11. **Relying on `UNIQUE(name)` to deduplicate ingredients.** The constraint
    compares raw strings, so `牛奶(全脂)` and `牛奶（全脂）` are two different
    rows to SQLite. Normalized equality (full-width → half-width, whitespace
    folding, trim) is enforced in the service by `resolveIngredientByName`
    (`modules/ingredients/service.ts`), whose single implementation lives in
    `src/shared/ingredient-names.ts` — shared with the frontend mock so the two
    cannot drift. The DB constraint is a backstop for exact duplicates, not the
    rule.
12. **Writing a table with no comment, assuming the name is self-evident.**
    `recipe_id` is obvious; `recipe_source` ("provider key, kept for display
    without storing the content") is not, and neither is a nullable FK whose
    `NULL` carries a meaning. The reader is in DBeaver with no other context —
    the comment is the documentation (`database-guidelines.md` → Schema
    Comments).
13. **Trying to `UPDATE sqlite_master` from application code.**
    `better-sqlite3` runs SQLite in defensive mode, where the statement fails
    with `table sqlite_master may not be modified`. Comments belong in the
    migration file; rewriting an existing database is a one-off maintenance
    task (`scripts/sync-schema-comments.mjs`), never a runtime code path.
14. **Writing the table description above `CREATE TABLE`.** It looks right in
    the file and reads fine in review, but SQLite stores only the statement
    text, so the comment never reaches `sqlite_master` and DBeaver shows a
    table with no description. Put it between the table name and `(`
    (`database-guidelines.md` → Schema Comments). This shipped once already:
    the first pass at M2 comments put every table description above the
    statement and had to be redone.


## Scenario: Actual deductions and durable confirmation idempotency

### 1. Scope / Trigger
A confirmation crosses UI, HTTP, service and SQLite. Button disabling and
`retry: false` do not prevent a replayed HTTP request, and clamping stock without
clamping the event makes undo invent inventory.

### 2. Signatures
- `POST /api/consumption` → `ConsumptionEvent` (201, including replay).
- `ConsumptionInputSchema` requires `idempotencyKey: UUID`.
- New migration `006_consumption_idempotency.sql` adds nullable
  `consumption_events.idempotency_key` and `request_hash`, with a unique key
  index. Pre-existing rows remain NULL; never edit migration 003.

### 3. Contracts
- One key per confirmation screen/intent; rerenders and explicit retries reuse
  it. Re-entering confirmation creates a new key. HTTP forwards it unchanged.
- Hash the canonical recipe reference and item payload sorted by inventory id.
  Do not include the key or current stock in the hash.
- Inside `db.transaction(fn).immediate()`, resolve a prior key before consulting
  current inventory; same request returns its current original event, even
  after undo. Different payload with the same key is a conflict.
- Each applied line is `Math.min(requested, currentStock)`; only positive
  applied amounts enter history. Undo adds those amounts to current stock.
- Validation/calculation, stock changes, key and event writes commit together.
  Mock uses staged state updates for the same atomic semantics.
- New-key confirmations are distinct intents. Do not auto-retry mutations.
  No environment variables or new dependencies are required.

### 4. Validation & Error Matrix
| Condition | Result |
|---|---|
| Missing/malformed UUID, nonpositive quantity, duplicate inventory id | 400 validation_failed |
| Missing inventory item | 404 not_found |
| Changed stock unit | 400 validation_failed |
| All actual amounts zero | 409 conflict; no event or reserved key |
| Some actual amounts zero | Skip zero lines; commit positive amounts |
| Known key, same normalized payload | Return original event; no stock write |
| Known key, different payload | 409 conflict; no write |

### 5. Good/Base/Bad Cases
- Base: stock 4, request 2 → stock 2, event 2.
- Good: stock 2, request 5 → stock 0, event 2; undo restores 2.
- Bad: saving request 5 as event quantity would make undo incorrectly restore 5.

### 6. Tests Required
Assert actual quantities in both response and SQL; undo after over-request and
manual correction; mixed/all-zero behavior; atomic rollback without reserving
the key; duplicate-line rejection; repeated/concurrent same-key requests,
reordered items, different payload conflict, distinct keys, replay after undo,
and persistence across a connection reopen. UI retry keeps its key; mock mirrors
the server, HTTP transmits the UUID, and normal query invalidation still runs.

### 7. Wrong vs Correct
- Wrong: `UPDATE ... MAX(0, quantity - requested)` then save `input.items`.
- Correct: calculate `applied = Math.min(requested, stock)`, update by applied,
  and save only applied items within the immediate transaction.
- Wrong: assuming a disabled submit button provides backend idempotency.
- Correct: persist the intent key with a unique constraint and check it under
  the same transaction as inventory/event writes.

## Scenario: Undo unit conflicts

### 1. Scope / Trigger
Undo after manual correction must not add historical quantities in another unit.

### 2. Signatures
`undoConsumption(deps: ConsumptionDeps, eventId: string): ConsumptionEvent`;
`POST /api/consumption/:id/undo` has no body. No migration/env change.

### 3. Contracts
In the immediate transaction validate every historical item exists and current
unit equals historical unit before any write. Add actual recorded amounts to
current stock, flip original status, insert reversing event. Mock follows the
same atomic rule. Manual unit editing stays available.

### 4. Validation & Error Matrix
| Condition | Result |
| --- | --- |
| Missing item / changed unit | 409 conflict; actionable correction message; no writes |
| Already undone | 409 conflict |
| Missing event / reversing event | 404 not_found |
| All units equal | Restore actual quantities, preserve history |

### 5. Good/Base/Bad Cases
Base: deduct 2 个 then undo adds 2 个. Good: manual quantity correction survives,
undo adds 2. Bad: changing to 盒 must not silently add 2 盒.

### 6. Tests Required
Service/HTTP/mock consumption tests assert mixed-line conflict leaves quantities,
original status, reversing rows and recently-cooked state unchanged. Inject missing
target defensively; retain actual-amount and idempotency regressions.

### 7. Wrong vs Correct
Wrong: add each line before checking later units. Correct: validate the whole
intent inside `db.transaction(...).immediate()` before moving stock.

## Scenario: Offline restore validation and replacement

### 1. Scope / Trigger
Backup and restore must reject unrelated SQLite files before replacement.
Infrastructure SQL belongs in `src/server/db/validate.ts`, not domain services.

### 2. Signatures
- `node scripts/restore.mjs --list` / `--check <file>`.
- `node scripts/restore.mjs [--from <file>] [--to <directory>] [--force]`.
- `validateDatabase(db: Db, current = false): void`.
- `snapshotDatabase(source: string, destination: string): void`.
- `verifyApplicationBackup(file: string): { ok: boolean; detail: string }`.
- `restoreDatabase(source: string, directory: string, force: boolean): string`
  returns old preserved snapshot path or empty string.
- `verifyBackupFile(file)` keeps `{ ok, detail }` for scheduler/deploy callers.

### 3. Contracts
Validate integrity/FKs, continuous migration names/versions 1–6 and migration-derived
tables/columns/indexes/FKs before upgrading an isolated snapshot. Compare normalized
sqlite_master definitions too: PRAGMAs omit CHECKs. Ignore SQL comments for historical
documentation compatibility; reject extra triggers/views. Never migrate source or
old target. Use SQLite snapshots including committed WAL, not main-file copies.
`BACKUP_DIR` selects completed backups; omitted --from selects newest, omitted --to
uses a temporary drill. No new env keys or business migrations.

Lock real target directory with `.restore.lock` using wx. Release only when path
identity matches the owned descriptor. Reserve UUID staging/preserved paths
exclusively. Nonempty targets require force; reject aliases and orphan sidecars.
Before sidecar removal/replacement validate a self-contained old snapshot. Retain
preserved snapshots and failure diagnostics, cleanup only owned staging files.
Force/lock never prove downtime: stop all writers and backup schedulers and use an
exclusive one-shot container. Source must be completed and no longer rewritten.

### 4. Validation & Error Matrix
| Condition | Result |
| --- | --- |
| Duplicate/unknown/missing argument; combined list/check | CLI nonzero |
| Version 0/future/gap/name mismatch, malformed schema/FK/CHECK, extra trigger/view | Reject before replacement |
| Valid versions 1–6, including zero business rows | Upgrade isolated snapshot to 6 and revalidate |
| Nonempty without force / alias / orphan sidecar / existing lock | Refuse; preserve databases and other owner's lock |
| Snapshot/upgrade failure | No target replacement |
| Failure after old snapshot exists/replacement starts | Nonzero; keep snapshot and diagnostic |
| Backup validation failure | `{ ok: false, detail }`; do not delete old good backups |

### 5. Good/Base/Bad Cases
Base: v6 into empty temp directory. Good: v1 upgrades only its snapshot; forced
offline replacement preserves committed WAL. Bad: main-file copy followed by WAL
deletion silently loses committed transactions.

### 6. Tests Required
`src/server/db/restore.test.ts` uses temporary databases: versions1–6, malformed
metadata/schema/FKs/CHECKs/extra objects, immutable source, refusal, aliases, WAL,
cross-process contention, replacement lock ownership and failure preservation.
Backup tests assert shared validation prevents good-backup removal. Local tests
do not establish image permissions, real-volume recovery or stopped writers.

### 7. Wrong vs Correct
Wrong: integrity plus MAX(version)=6, then overwrite destination. Correct: exact
historical validation, isolated snapshot upgrade, old-state preservation, then
replacement under an owned directory lock with all writers stopped.
