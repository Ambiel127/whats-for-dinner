# Quality Guidelines

> Code quality standards for frontend development.

---

## Overview

Two ground truths for this frontend:

1. **It is used on a phone, one-handed, in a kitchen.** Layout, touch target
   size, and failure recovery are functional requirements, not polish.
2. **It must work offline-hostile and network-flaky.** A failed request must
   always leave a path forward.

There is no CSS-in-JS build step, no bundler plugin beyond Tailwind, and no
frontend state library. Any PR that adds a dependency to solve a five-screen
problem should justify itself.

---

## Tooling

```bash
npm run lint         # eslint, zero warnings tolerated
npm run typecheck    # tsc --noEmit
npm test             # vitest
npm run build        # vite build — must succeed before merge
```

`tsc --noEmit` is the real gate. `vite build` does not type-check; a build that
succeeds can still ship type errors.

---

## Forbidden Patterns

| Forbidden | Why |
|---|---|
| `any` | Silently disables the type system for its whole expression |
| `as` on network data | A cast the compiler cannot verify; use `Schema.parse` |
| `!` non-null assertion on API data | Turns a missing field into a white screen |
| `dangerouslySetInnerHTML` | Recipe step text is third-party content; XSS vector |
| `bg-[#hex]`, `p-[13px]`, `text-orange-600` | Bypasses `theme.css`; forks the visual language |
| Inline `style={{ color }}` for static values | Same as above |
| `localStorage` for session/inventory/recipe state | A second source of truth that outlives the cookie and the server |
| `refetchInterval` / keep-alive polling | Violates the non-polling 7-day idle session rule (`design.md` §4.4) |
| Caching API responses in the service worker | Serves stale stock, the exact failure the rule prevents |
| `Date.now()` comparisons against expiry dates | Timezone- and midnight-dependent; expiry ranking is server-side |
| Default exports | Silent renames, inconsistent imports |
| `console.log` left in a component | Production noise; use the shared logger or delete it |
| Storing an uploaded label image anywhere | PRD: the photo must never be persisted |

---

## Required Patterns

- **Every screen handles four states**: loading, error, empty, populated.
  Skipping "error" is the most common omission and the one users hit first.
- **Errors say what to do next.** `连接失败，正在重试` or `保存失败，点此重试` —
  never a bare `Error` or a raw error object.
- **Destructive actions confirm and offer undo.** Deduction confirms first and
  exposes undo afterwards; the undo adds a reversing record rather than hiding
  the original.
- **Uncertainty is shown, not guessed.** Short/over-limit supplies, unknown
  quantities, and unmatched ingredients are labelled as approximate. Never
  render a number the user did not provide as if it were exact.
- **Status has text, not only colour** (`临期` beside the orange, `缺少` beside
  the red).
- **Safe areas and dynamic viewport** are respected: `env(safe-area-inset-*)`
  on the bottom bar and `100dvh`, not `100vh`.
- All user-facing copy is zh-CN. Code identifiers are English.

---

## Testing Requirements

Vitest + Testing Library. The point is not coverage percentage; it is covering
the logic that the PRD actually constrains.

**Must be tested:**

| Area | What the test asserts |
|---|---|
| Recommendation rendering | manual results use separate full/partial sections with headings and counts, full first; hide empty sections and only show a divider when both exist; preserve server order within each section and label missing ingredients; full means all selected ingredients are included, not that stock is complete; expiring-mode layout is unchanged |
| Deduction confirmation | the default quantity prefills when units match; when units differ the recipe amount is shown as reference only and is **not** auto-filled; failed submission retries reuse a UUID intent key, while a newly entered confirmation gets a new key |
| Undo | an undone deduction restores only the actual applied quantity and the record remains visible; mock and live agree on over-request clamping and replaying a confirmation after undo |
| Recently-cooked badge | renders for a non-expired marker, disappears after 14 days, does not disable or reorder the card |
| Expiry display | an expired item is still listed and still selectable |
| OCR review | confirming submits exactly the edited values; cancelling discards without calling the create endpoint |
| Empty/error states | a failing request renders an error with a retry, not a blank screen |

**Network access in tests is forbidden.** Tests run against `api.mock` (or a
per-test fake satisfying the same interface). A test that hits a paid recipe or
OCR API, or uploads a real label photo, is a bug in the test.

```tsx
// the mock is the default in tests — no fetch, no MSW needed for most cases
vi.mock('../api', () => ({ api: mockApi }));
```

Prefer querying by role and accessible name (`getByRole('button', { name: '确认并入库' })`)
over test ids; it asserts the accessibility contract at the same time.

---

## Common Mistakes

### 1. `user.type` mangles a JSON textarea

**Symptom**: A test that pastes recipe JSON throws, or submits a string with
characters missing.

**Cause**: `{`, `[` and `{{` are **key descriptors** in `userEvent.type`, not
literal characters. Typing JSON through it is interpreted as a key sequence.

**Fix**: Use `fireEvent.change(textarea, { target: { value: json } })` for
paste-style input. Keep `user.type` for ordinary text fields, where it is the
better simulation.

**Prevention**: Any field whose content is structured data (JSON, dates,
numbers) is set, not typed.

### 2. The segmented control is a tablist, not a row of buttons

**Symptom**: `getByRole('button', { name: '按到期日' })` finds nothing, even
though the control is visibly rendered.

**Cause**: `components/SegmentedTabs.tsx` renders `role="tablist"` with
`role="tab"` children.

**Fix**: Query `getByRole('tab', { name: … })`. This also asserts the
accessibility contract, which is the reason to query by role at all.

### 3. A label that appears on every card needs a card scope

**Symptom**: `getByText('缺少')` throws "found multiple elements".

**Cause**: Recommendation cards each render their own `已有` / `缺少` labels.

**Fix**: Scope to the card — `within(card).getByText('缺少')` — and assert
**ordering** with `a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING`
rather than by DOM index, so the assertion states the rule (full before partial)
instead of an incidental position.

### 4. `content-type: application/json` on a request with no body

**Symptom**: `POST /api/consumption/:id/undo` returns 400 `validation_failed`
in the browser, while the route's own integration test is green and the service
works when called directly.

**Cause**: The header was set unconditionally. Fastify rejects a JSON-declared
request with an empty body (`FST_ERR_CTP_EMPTY_JSON_BODY`) before the handler
runs, so the failure looks like payload validation.

**Fix**: In `src/web/lib/http.ts` → `fetchPayload`, attach the header **only**
when a JSON string body exists:

```ts
const headers =
  typeof init?.body === 'string' ? { 'content-type': 'application/json' } : undefined;
```

This also leaves `FormData` uploads to set their own multipart boundary. When a
body-less POST 400s, suspect the header before the handler.

---

## Machine-Readable Checks

The AI sub-agents run these before reporting completion. A PR is not ready
until all pass.

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

---

## Manual Verification (cannot be automated here)

Run these on a real iPhone before claiming a UI change is done. The browser's
responsive emulator does not reproduce any of them:

- [ ] Bottom nav clears the home indicator (safe-area inset)
- [ ] No page-level rubber-band scroll; the layout height is correct with the
      Safari toolbar visible and hidden (`100dvh`)
- [ ] Every tappable control is comfortably ≥ 44 px, one-handed
- [ ] Numeric and date inputs open the right keyboard
- [ ] One-handed reach: primary action on each screen is in the lower half
- [ ] A slow/failed request shows a recoverable error, not a spinner forever

---

## Code Review Checklist

- [ ] No `any`, no unsafe `as`, no `!` on API data
- [ ] Every screen has loading / error / empty / populated
- [ ] No hex colours, no magic pixel values outside `theme.css`
- [ ] Server data is not mirrored into `useState`
- [ ] Every mutation invalidates `inventory`, `consumption`, **and**
      `recommendations`
- [ ] No new polling, no API caching in the service worker
- [ ] Touch targets ≥ 44 px; status conveyed by text as well as colour
- [ ] Async work has cleanup (abort / object URL revocation)
- [ ] Tests use the mock API; no live external calls
- [ ] User-facing strings are zh-CN and actionable
