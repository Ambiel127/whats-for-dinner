# Error Handling

> How errors are defined, raised, mapped, and logged.

---

## Overview

One error taxonomy, one response envelope, one place that maps between them.

- **Domain code throws** a typed error. It does not build HTTP responses.
- **`http/error-handler.ts` maps** every thrown error to the envelope.
- **Route handlers do not `try`/`catch`.** A `catch` that exists only to
  reshape an error is a code smell; the central handler already does it.

This gives the frontend a single shape to parse and makes the error path as
testable as the success path.

---

## Error Types

```ts
// src/server/http/errors.ts
export type ErrorCode =
  | 'unauthorized'          // 401 — no or expired session
  | 'not_found'             // 404 — entity does not exist, or is hidden from the caller
  | 'validation_failed'     // 400 — the request body is malformed or violates a rule
  | 'conflict'              // 409 — the request contradicts current state (e.g. undoing an undone event)
  | 'provider_unavailable'   // 502 — an upstream OCR/recipe provider failed
  | 'rate_limited'          // 429 — provider quota exhausted, or the caller is throttled
  | 'internal';             // 500 — a bug

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,              // user-facing, zh-CN, actionable
    readonly status: number,
    readonly details?: unknown,   // safe to send; never contains secrets
  ) { super(message); }
}

export class ValidationError extends AppError { /* status 400 */ }
export class NotFoundError extends AppError { /* status 404, "找不到这条记录" */ }
export class UnauthorizedError extends AppError { /* status 401, "登录已过期，请重新登录" */ }
export class ConflictError extends AppError { /* status 409 */ }
export class ProviderUnavailableError extends AppError { /* status 502 */ }
```

Two rules about `message`:

1. **It is user-facing and already localized (zh-CN).** The frontend renders it
   directly. It must say what the user can do, not what the code detected:
   `识别服务暂时不可用，可以手动填写` — not `ECONNREFUSED`.
2. **It never contains internal detail.** No file paths, no SQL, no stack
   frames, no provider raw response, no secret.

Everything thrown that is *not* an `AppError` is a bug. It is logged at `error`
with the full stack and returned to the client as a generic 500 — the real
message is never leaked.

---

## Error Handling Patterns

**Throw, don't return errors.** A service function returns the value or throws.
A `{ ok: false, error }` return type forces every caller to branch and lets one
caller forget.

```ts
// good
export function getItem(id: string): InventoryItem {
  const row = inventoryRepository.getById(id);
  if (!row) throw new NotFoundError('inventory_item', id);  // never leaks the id to the client
  return row;
}
```

**Validate at the entry point.** The route parses the body with the shared Zod
schema. Internal functions receive already-valid values and do not re-validate.

**Check invariants in the service, enforce them in both.** The
`quantity >= 0` CHECK constraint is a backstop; the service still clamps
explicitly, because clamping is a product rule ("用完" means "whatever is
left") and silently relying on the constraint would turn a clamp into a 500.

**Wrap provider calls at the adapter boundary.** An external provider's failure
is a first-class, expected outcome — not an unexpected exception. Translate it
once, at the adapter:

```ts
// modules/ocr/providers/baidu.ts
try {
  return await callProvider(img);
} catch (cause) {
  logger.warn({ provider: 'baidu', err: cause }, 'ocr provider call failed');
  throw new ProviderUnavailableError('识别服务暂时不可用，可以手动填写');
}
```

The caller then never sees a raw provider error, and the message tells the user
the OCR step is optional — the manual entry path stays open.

**Never swallow.** An empty `catch {}` hides the failure and produces a blank
screen with no diagnostic. Either handle it or let it propagate.

---

## API Error Responses

Exactly one envelope, for every failure, from every route:

```jsonc
{
  "error": {
    "code": "validation_failed",
    "message": "数量必须是大于 0 的数字",
    "details": { "field": "quantity" }   // optional, safe to expose
  }
}
```

- Status codes: 400 malformed, 401 unauthenticated, 404 missing, 409
  contradictory, 429 throttled, 502 provider failure, 500 bug.
- The envelope is `ApiErrorSchema` in `src/shared/schemas.ts`, so the frontend
  parses it with the same declaration the server validates.
- `details` is optional and must be safe to expose: field names, allowed
  values. Never a stack, a query, or a provider payload.
- Non-`AppError` throws become `{ code: 'internal', message: '服务器出错了，请稍后重试' }`.
  That is the *only* place a generic message is acceptable.

```ts
// http/error-handler.ts
export function errorHandler(err: unknown, req: FastifyRequest, reply: FastifyReply) {
  if (err instanceof AppError) {
    // 4xx is expected; log at info/debug without a stack
    req.log.info({ code: err.code, requestId: req.id }, 'request failed');
    return reply.status(err.status).send({
      error: { code: err.code, message: err.message, details: err.details },
    });
  }
  // anything else is a bug — log fully, tell the client nothing
  req.log.error({ err, requestId: req.id }, 'unhandled error');
  return reply.status(500).send({
    error: { code: 'internal', message: '服务器出错了，请稍后重试' },
  });
}
```

---

## Service-Specific Rules

**401 vs. 403.** There is one account, so `unauthorized` covers "no valid
session". There is no ownership model to express, which is why `forbidden` is
absent from the taxonomy.

**Undo of an already-undone event** is a `conflict`, not a silent no-op. The
client shows the current state rather than pretending the second undo worked.

**Deducting more than remains** is not an error. Clamp to what is present,
record what actually moved, and return the resulting state — the user asked to
"use up" an item, and a half-empty item is a normal outcome.

**OCR with no usable text** is not an error. Return empty candidates and let the
user type. An OCR miss must never block inventory entry
(`design.md` §6, `research/ocr-strategy.md`).

**A missing recipe-provider licence** is not a runtime error path — it is a
launch gate. The adapter is simply not enabled; there is no "fallback to
scraping" branch to write.

---

## Common Mistakes

1. **`try`/`catch` in a route handler to re-shape an error.** The central
   handler already produces the envelope.
2. **Returning `{ message }` without `code`.** The frontend cannot branch on a
   string; it needs the machine-readable code.
3. **Putting the entity id in the client-facing message.** `找不到库存项 123`
   leaks internal identifiers and reads badly. Log the id, tell the user
   `找不到这条记录`.
4. **Leaking a provider's raw error to the browser.** It can contain the quota,
   the endpoint, or the API key. Translate at the adapter.
5. **An empty `catch {}`.** Prefer a crash with a stack to a silent no-op.
6. **Treating a validation failure on *output* as a client error.** A response
   that fails its own schema is a `500` — the server produced invalid data.
7. **Throwing a string.** `throw 'not found'` has no stack and no type; always
   an `Error` subclass.
8. **A `catch` that logs at `error` for an expected 4xx.** Routine 401s would
   drown the log. Expected outcomes log at `info` or `warn`.
9. **A path-parameter name that does not match the schema key.**
   `app.post('/api/consumption/:eventId/undo')` + `IdParamSchema.safeParse(
   req.params)` always fails, because `req.params` is `{ eventId }` and the
   schema requires `{ id }`. The user sees `validation_failed` / 400 on a route
   whose entity exists — and the automated undo test passes anyway when it
   builds fixtures with non-`id`-shaped ids. Keep the param name equal to the
   schema key (`:id`), and let a 404 be the only "wrong id" answer.
10. **A body-less `POST` that still declares `content-type: application/json`.**
    Fastify rejects it with `FST_ERR_CTP_EMPTY_JSON_BODY` before the handler
    runs, which the central handler maps to a 400 `validation_failed` — so a
    clean `POST /api/.../undo` with no payload looks like a validation bug.
    Set `content-type` only when a body is actually sent
    (`src/web/lib/http.ts` → `fetchPayload` does exactly this: the header is
    added only when `typeof init?.body === 'string'`).
