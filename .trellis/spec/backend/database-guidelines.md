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
- Migrations are forward-only. There is no down-migration; recovery is
  "restore the backup". This is deliberate: a down-migration that drops a column
  destroys the history the product promises to keep.
- Schema changes that could lose data must be called out in the PR description
  and require a fresh verified backup first.
- Never `DROP` a table or column that holds history. Add columns as nullable, or
  with a default; the old code path must keep working until the new one ships.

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
