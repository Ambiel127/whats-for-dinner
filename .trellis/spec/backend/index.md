# Backend Development Guidelines

> Conventions for the Fastify API in `src/server/`.

---

## Stack

**Version snapshot: 2026-09-30 (npm `latest`), the same pass as the frontend
spec.** Write these exactly; do not use `^` ranges for the majors below. The set
is only proven co-installable by the first `npm install` in the scaffold step.

| Concern | Choice | Pin |
|---|---|---|
| Runtime | Node.js | 22 LTS |
| Language | TypeScript (strict), ESM | `typescript@7.0.2`, `@types/node@26.6.5` |
| HTTP | Fastify | `fastify@5.12.7`, `@fastify/static@10.1.6`, `@fastify/cookie@11.1.3`, `@fastify/helmet@13.2.0` |
| Database | SQLite via `better-sqlite3` | `better-sqlite3@13.0.3`, `@types/better-sqlite3@9.6.0` |
| Validation | Zod, schemas shared with the frontend | `zod@4.6.7` |
| Logging | `pino` (Fastify's built-in logger) | `pino@10.4.0`, `pino-pretty@13.2.0` |
| Dev runner | TS execution without a build step | `tsx@4.23.15` |
| Tests | Vitest | `vitest@5.0.4` |
| Lint / format | ESLint + Prettier | `eslint@10.12.0`, `typescript-eslint@8.71.2`, `prettier@3.9.10` |

The lockfile is the final authority; this table makes the intended versions
reviewable in the spec.

No ORM, no Redis, no external database, no microservices. One process serves
the JSON API and the built frontend bundle. See `design.md` §3.

---

## The Three Non-Negotiables

1. **Inventory is current state; deductions are events.** A deduction writes
   the new quantity and records an event in one transaction. An undo writes the
   restored quantity and a reversing event. Nothing ever replays history to
   recompute a quantity. (`design.md` §4.1)
2. **Nothing external is persisted without a recorded licence to do so.** A
   recipe provider response is not storage-permitted just because the API
   returned it. OCR images are never written to disk, the database, or a log.
3. **One way to fail.** Every error leaving the process is the envelope in
   `error-handling.md`. No ad-hoc `{ message }` shapes.

---

## Guidelines Index

| Guide | Description |
|---|---|
| [Directory Structure](./directory-structure.md) | Module layout, where domain logic lives, route registration |
| [Database Guidelines](./database-guidelines.md) | Schema, migrations, transactions, the event model |
| [Error Handling](./error-handling.md) | Error taxonomy, the response envelope, provider failures |
| [Logging Guidelines](./logging-guidelines.md) | Levels, what must never be logged, request IDs |
| [Quality Guidelines](./quality-guidelines.md) | Forbidden patterns, test requirements, review checklist |
| [Generated Assets](./generated-assets.md) | Build-time artifacts: what is committed, determinism, the empty-seed guard |

---

## Fast Reference

**Request lifecycle**

```text
route handler → Zod parse → domain service → repository → SQLite
                     ↓
               ApiError → error envelope
```

Route handlers authenticate, parse, and delegate. They contain no SQL and no
business rules. Domain services contain the rules and are unit-testable without
a server. Repositories own SQL and are the only layer that touches the database
handle.

**Before you commit**

```bash
npm run typecheck && npm run lint && npm test
docker compose config
```

---

## Deliberate Deviations From Common Practice

Recorded so they are not "fixed" by a future contributor:

| Deviation | Reason |
|---|---|
| Hand-written SQL, no ORM | The schema is small and the semantics are exact (event/history model); an ORM's abstraction would obscure the transaction boundaries that matter |
| `better-sqlite3` (synchronous) | Single-user, single-process, low write rate. Synchronous calls remove an entire class of race conditions, and Fastify handles the blocking fine at this scale |
| Full text or steps of external recipes not stored by default | Storage is a licensed right, not a technical capability (`design.md` §4.2) |
| No unit conversion anywhere | The PRD forbids it; mixed units are surfaced to the user as reference only |
| Passwords from environment variables, not a user table | Single account, no registration (`design.md` §4.4) |
| No refresh-token flow | One opaque session id cookie with sliding idle expiry is sufficient and simpler |
| Two TypeScript installs side by side | `tsc` is `typescript@7.0.2` (the native port, type-check only) and `tsc6` is `@typescript/typescript6@6.0.2` (used for emit). `typecheck` runs `tsc`; `build:server` runs `tsc6`. Do not consolidate these into one package — see the note below |

---

## Related Specs

### The two TypeScript binaries are deliberate

`package.json` aliases both compilers, and the scripts use each for what it is good at:

```jsonc
"@typescript/native": "npm:typescript@7.0.2",              // provides `tsc`  — type-check only
"typescript":        "npm:@typescript/typescript6@6.0.2",  // provides `tsc6` — used for emit
```

- `npm run typecheck` → `tsc -p tsconfig.server.json && tsc -p tsconfig.web.json`
- `npm run build:server` → `tsc6 -p tsconfig.build.json && node scripts/copy-runtime-assets.mjs`

`tsconfig.base.json` sets `noEmit: true`; `tsconfig.build.json` is the only config that flips it back on. If you add a script that compiles, decide explicitly which binary it needs. `vite build` does **not** type-check, so a green build is not evidence that the types are clean — `npm run typecheck` is the gate.

---

## Related Specs

- `../frontend/` — the PWA that consumes this API
- `../guides/cross-layer-thinking-guide.md` — boundary contracts
- `.trellis/tasks/09-29-wfd-product-planning/design.md` — architecture and data model
- `.trellis/tasks/09-29-wfd-product-planning/research/recipe-api-rights.md` — launch gates for recipe sources
- `.trellis/tasks/09-29-wfd-product-planning/research/ocr-strategy.md` — OCR provider constraints
