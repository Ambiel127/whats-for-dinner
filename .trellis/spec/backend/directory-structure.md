# Directory Structure

> How backend code is organized in this project.

---

## Overview

A single Fastify process with domain modules. Each module is a folder with the
same internal shape, so "where does this go" has one answer regardless of which
feature you are in.

Hard rules:

- **Route handlers contain no SQL.** They authenticate, parse, and call a
  service.
- **Services contain no SQL.** They encode rules and orchestrate repositories
  inside transactions.
- **Only repositories import the database handle.** No other file may do so.
- **Modules do not import each other's repositories.** Cross-module work goes
  through a service, so the transaction boundary stays visible.

---

## Directory Layout

```text
src/
├── server/
│   ├── index.ts                  # process entry: env validation, listen
│   ├── app.ts                    # builds the Fastify instance (testable without listening)
│   ├── env.ts                    # Zod-validated environment; fails fast at boot
│   ├── db/
│   │   ├── connection.ts         # opens better-sqlite3, applies pragmas
│   │   ├── migrate.ts            # migration runner
│   │   └── migrations/
│   │       ├── 001_init.sql
│   │       ├── 002_ingredients.sql
│   │       └── ...
│   ├── http/
│   │   ├── error-handler.ts      # the single error → envelope mapper
│   │   ├── auth-plugin.ts        # session cookie guard applied to /api/*
│   │   └── request-context.ts    # request id, logger binding
│   ├── modules/
│   │   ├── auth/
│   │   │   ├── routes.ts
│   │   │   ├── service.ts
│   │   │   ├── repository.ts
│   │   │   └── session-cookie.ts
│   │   ├── inventory/
│   │   │   ├── routes.ts
│   │   │   ├── service.ts
│   │   │   ├── repository.ts
│   │   │   └── ingredient-matching.ts
│   │   ├── recipes/
│   │   │   ├── routes.ts
│   │   │   ├── service.ts
│   │   │   ├── repository.ts     # local, licensed recipes only
│   │   │   └── sources/
│   │   │       ├── source.ts     # the RecipeSource interface
│   │   │       ├── local.ts      # licensed / original recipes in SQLite
│   │   │       └── <provider>.ts # one adapter per approved provider
│   │   ├── recommend/
│   │   │   ├── routes.ts
│   │   │   └── service.ts        # ranks recipes against current stock
│   │   ├── consumption/
│   │   │   ├── routes.ts
│   │   │   ├── service.ts
│   │   │   └── repository.ts
│   │   ├── ocr/
│   │   │   ├── routes.ts
│   │   │   ├── service.ts        # orchestrates provider call + parsing
│   │   │   ├── field-parser.ts   # deterministic keyword/date parsing
│   │   │   └── providers/
│   │   │       └── <provider>.ts
│   │   └── backup/
│   │       ├── service.ts
│   │       └── scheduler.ts
│   └── static.ts                 # serves the built frontend, SPA fallback
└── shared/
    ├── schemas.ts                # Zod DTOs — shared with the frontend
    └── types.ts
```

---

## Module Organization

Every module has the same four files, and only the ones it needs:

| File | Responsibility | May import |
|---|---|---|
| `routes.ts` | HTTP surface: method, path, auth, parse, delegate | `service.ts`, shared schemas |
| `service.ts` | Business rules, orchestration, transaction boundaries | its own `repository.ts`, other modules' `service.ts` |
| `repository.ts` | SQL. One function per query. Returns DTOs. | `db/connection.ts`, shared schemas |
| `*-matching.ts`, `*-parser.ts` | Pure functions, no I/O | shared types only |

A route handler should read like this and nothing more:

```ts
// modules/consumption/routes.ts
app.post('/api/consumption', { preHandler: requireSession }, async (req) => {
  const input = ConsumptionInputSchema.parse(req.body);
  return consumptionService.confirm(input);
});
```

All error translation happens in `http/error-handler.ts`. A handler that
`try`/`catch`es just to rewrite an error is a red flag — throw the domain error
and let the central handler map it.

---

## Naming Conventions

| Kind | Rule | Example |
|---|---|---|
| File | `kebab-case.ts` | `field-parser.ts` |
| Module folder | singular, lowercase | `modules/inventory/` |
| Service | `<noun>Service` | `inventoryService` |
| Repository | `<noun>Repository` | `inventoryRepository` |
| Pure module | `camelCase` functions | `parseExpiryCandidates(text)` |
| SQL table | `snake_case`, plural | `inventory_items` |
| SQL column | `snake_case` | `expiry_date` |
| Migration | `NNN_description.sql`, zero-padded | `003_consumption_events.sql` |
| Zod schema | `PascalCaseSchema` | `InventoryItemSchema` |
| Exported type | `PascalCase` via `z.infer` | `InventoryItem` |

TS uses `camelCase`; the database uses `snake_case`. Convert at the repository
boundary — do not carry `snake_case` into the service layer.

---

## Where Does New Code Go?

1. New HTTP endpoint → add to the owning module's `routes.ts`.
2. New rule about what may happen → that module's `service.ts`.
3. New query → that module's `repository.ts`.
4. New external provider → a new adapter under that module's `sources/` or
   `providers/`, implementing the existing interface. Never branch on provider
   name inside the service.
5. New table or column → a new numbered migration; never edit an applied one.
6. New shared shape → `src/shared/schemas.ts`.

If the answer is "a new top-level module", that is a real design decision —
raise it before writing code.
