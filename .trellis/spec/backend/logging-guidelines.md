# Logging Guidelines

> Structured logging with `pino`, and the data that must never enter a log.

---

## Overview

Fastify ships `pino`. Use `request.log` inside a request and the injected
`logger` elsewhere — never `console.log`.

The dominant risk in this project is not log volume; it is **logging the wrong
thing**. The application handles label photos, OCR text, a password from the
environment, and session cookies. Any of those appearing in a log file that
lives on a VPS is a privacy failure, and the PRD forbids persisting label images
and OCR text.

**When in doubt, log the identifier and the outcome, not the content.**

---

## Log Levels

| Level | Use for | Examples |
|---|---|---|
| `fatal` | The process cannot continue | Migration failed; `/data` not writable; env invalid |
| `error` | A bug, or a 5xx the user cannot act on | Unhandled exception; response failed its own schema; backup write failed |
| `warn` | A degraded but handled condition | OCR provider returned 502; recipe provider quota exhausted; backup retention delete failed |
| `info` | One line per meaningful state change | Server started and bound; login succeeded; deduction committed; backup written |
| `debug` | Development detail, off in production | SQL timing; recommendation score breakdown; parsed OCR candidate counts |
| `trace` | Almost never | Per-field parsing decisions in the OCR field parser |

Configured by `LOG_LEVEL`, defaulting to `info` in production and `debug` in
development. Do not raise the production default to `debug` to investigate
something — reproduce locally, or add a temporary targeted log.

**4xx responses are not errors.** A 401 or a validation failure is a normal
outcome and logs at `info` (see `error-handling.md`). Logging routine
unauthenticated hits at `error` buries real bugs.

---

## Structured Logging

Always log an **object first, message second**. The object is what gets
indexed; the message is for a human reading one line.

```ts
logger.info({ inventoryItemId, applied }, 'deduction line applied');

logger.warn({ provider: 'baidu', status: 502 }, 'ocr provider call failed');

logger.error({ err, requestId: req.id }, 'unhandled error');
```

A pino error must be passed as the `err` key so the serializer captures the
stack. `logger.error(error.message)` throws away everything useful.

**Standard fields**

| Field | Meaning |
|---|---|
| `requestId` | Fastify's `req.id`, present on every request log line |
| `userId` | The single account; useful to distinguish a real session from an anonymous probe |
| `route` | The route template (`/api/inventory/:id`), not the resolved URL |
| `durationMs` | Handler time, for external calls especially |
| `err` | The error object, with its stack |

**Never build a message by string concatenation.** `'deducted ' + qty + ' of ' + id`
produces an unqueryable line and invites accidental inclusion of sensitive
values.

---

## What to Log

Log these — they are the events you will actually need during an incident:

- **Startup**: port, data directory, backup directory, migration version,
  whether OCR and recipe providers are enabled (never their keys).
- **Auth**: successful login, logout, and a rejected request (`requestId` only,
  never the submitted credential).
- **Inventory changes**: create, quantity correction, zero-out, and delete —
  with the item id and the new quantity. These are the writes a user will ask
  about.
- **Consumption**: one line per confirmed event, with the event id, recipe id,
  and the number of affected items. Undo likewise.
- **Backup**: success with the filename and byte size, or failure with the
  error. A silently failing backup is the worst possible failure in this app.
- **External calls**: provider name, outcome, and duration. Not the payload.
- **Migration**: the version applied, and a clear statement when none were
  needed.

---

## What NOT to Log

Non-negotiable. These are PRD constraints, not preferences:

| Never log | Why |
|---|---|
| `APP_PASSWORD` or any part of it | Credential leakage; the value comes from the environment and must never reach a log sink |
| The session cookie / session id | The session id is a bearer token; anyone reading the log can impersonate the user |
| **The label image**, its bytes, or a base64/data-URL encoding of it | The PRD forbids persisting label photos. A log file is persistence (`design.md` §4.3) |
| The image filename from the phone | Often contains a timestamp, a location hint, or a person's name |
| **OCR full text (`rawText`)** | It is derived from the label and is the same data class as the image (`research/ocr-strategy.md`) |
| A provider request/response body | May echo the image, the OCR text, or the API key |
| A full request body for OCR or auth endpoints | Contains photo bytes or credentials by construction |
| The database file path in a client-facing error | Internal detail; log it server-side only |
| `Set-Cookie` response headers | Contains the session id |

**Safe substitutes**: log that an OCR request happened and its size in bytes
(`imageBytes: 412_003`), the number of candidates parsed, or the detected MIME
type. Volume, shape, and outcome are enough to diagnose a problem; content never
is.

```ts
// good — diagnosable, no content
req.log.info({ imageBytes: buf.byteLength, mime, provider, durationMs }, 'ocr request completed');

// forbidden — persists the label and its text
req.log.info({ image: buf.toString('base64'), rawText }, 'ocr result');
```

**Redaction is configured as a backstop, not a licence.** `pino` accepts a
`redact` option; set it for `req.headers.cookie`, `req.headers.authorization`,
and `res.headers['set-cookie']`. Redaction does not know about a base64 image
inside a body, so the rule is still "never put it there".

```ts
const logger = pino({
  redact: {
    paths: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    remove: true,
  },
});
```

---

## Common Mistakes

1. **`console.log`.** Not structured, not levelled, and not redacted. It also
   bypasses the request logger, so the line has no `requestId`.
2. **Logging the OCR response for "debugging".** It is exactly the data the
   product promises to discard.
3. **`logger.error(err)` without the `err` key.** Loses the stack.
4. **Logging at `error` for expected 4xx.** Buries genuine failures; use `info`.
5. **Interpolating values into the message string.** Produces an unindexable
   line and makes redaction impossible.
6. **Logging the resolved URL instead of the route template.** Turns request
   ids into unbounded log cardinality.
7. **Assuming `redact` protects you.** It only matches configured paths; a
   base64 image nested in a body is invisible to it.
8. **Logging a provider's response for a failure.** It can contain quota
   details and, for signature-bearing APIs, the credential.
