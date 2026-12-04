# State Management

> How state is managed in this project.

---

## Overview

Three kinds of state, three different homes. Most bugs in this codebase will
come from putting state in the wrong one.

| Kind | Home | Example |
|---|---|---|
| Server state | TanStack Query | inventory list, recipe detail, recommendations |
| Ephemeral UI state | `useState` in the owning screen | tab selection, draft OCR fields, step index |
| Session state | Context (`SessionProvider`) | who is logged in |

There is no Redux, no Zustand, no MobX, and no global app store. Five screens
do not need one. Add a store only when two distant subtrees need to mutate the
same client state — that has not happened yet.

---

## State Categories

**Server state** is anything the backend is the authority on. It is read
through TanStack Query, never mirrored into `useState`.

```tsx
// hooks/useInventory.ts
export function useInventory() {
  return useQuery({
    queryKey: ['inventory'],
    queryFn: () => api.inventory.list(),
  });
}
```

**Ephemeral UI state** dies with the screen. Draft form values, the currently
selected tab, which accordion is open — all `useState`. If state should survive
a navigation, it is either server state or it belongs in the URL.

**URL state** is for anything the user may share, reload, or expect the back
button to preserve: the selected tab on the recommendation screen, a recipe id
in a detail route. Use a search param rather than `useState`.

**Derived state is computed, never stored.** If `missingCount` can be computed
from `matches`, compute it during render. A `useState` + `useEffect` pair that
mirrors a prop is the most common React bug in review and is always wrong:

```tsx
// FORBIDDEN — drifts on every parent update that does not remount
const [missing, setMissing] = useState(props.missing);
useEffect(() => setMissing(props.missing), [props.missing]);
```

---

## Server State

**Query keys are hierarchical arrays.** `['inventory']`, `['inventory', id]`,
`['recipes', recipeId]`, `['recommendations', { mode, ingredientIds }]`. The
first element names the resource so an invalidation can target a whole family.

**Invalidate after mutation; never hand-patch the cache** unless the response
is the complete new state. Deduction and undo change current quantities and
history at once — a local `setQueryData` that updates one and forgets the
other produces a UI that disagrees with the database.

```tsx
const qc = useQueryClient();
const confirm = useMutation({
  mutationFn: api.consumption.confirm,
  onSuccess: () => {
    qc.invalidateQueries({ queryKey: ['inventory'] });
    qc.invalidateQueries({ queryKey: ['consumption'] });
    qc.invalidateQueries({ queryKey: ['recommendations'] });  // stock changed
  },
});
```

**Optimistic updates are opt-in per mutation, not a default.** Deduction waits for the applied server result because stock can change
concurrently; do not optimistically apply requested amounts. OCR and login also
wait for server confirmation.

**`staleTime` is 0.** This is a deliberate deviation from the usual
single-page-app default, required by
`design.md` §4.4: the PWA must not serve a cached answer about stock, session,
or recipe text, because a stale stock number directly produces a wrong
recommendation. Always refetch on mount.

**The service worker must not cache API responses.** Precache the app shell and
static assets only. A cached `GET /api/inventory` surviving a deduction is the
exact failure this rule exists to prevent.

**Recovery is explicit.** Use explicit retries (`retry: false`) for session-derived queries to avoid paused background recovery. Never auto-retry a
mutation: a retried deduction can double-deduct. A failed mutation shows an
error with an explicit retry the user taps.

### Mutation hooks and their invalidation map

Every write goes through a `useMutation` hook in `src/web/hooks/`. The
invalidation list is part of the contract, not an implementation detail:
forgetting one leaves a screen showing data the server has already replaced.

| Hook | Invalidates |
|---|---|
| `useCreateInventory` | `['inventory']`, `['ingredients']`, `['recommendations']` |
| `useUpdateInventory` | `['inventory']`, `['recommendations']` |
| `useDeleteInventory` | `['inventory']`, `['recommendations']` |
| `useCreateIngredient` | `['ingredients']` |
| `useUpdateIngredient` | `['ingredients']` |
| `useDeleteIngredient` | `['ingredients']`, `['inventory']` |

Two entries are easy to miss and both are load-bearing:

- **`useCreateInventory` also invalidates `['ingredients']`** because the server
  auto-creates an ingredient when the typed name is new
  (`ensureIngredientForName`). Without it, the ingredients screen is missing the
  row the user just caused.
- **`useDeleteIngredient` also invalidates `['inventory']`** because deleting an
  ingredient sets `ingredient_id` to `NULL` on every linked item — the inventory
  list is stale even though no item row was touched.

---

## When to Use Global State

Promote state out of a screen only when at least one is true:

1. Two sibling subtrees that cannot share a parent need to read and write it.
2. It must survive a route change without being serializable into the URL.
3. It is genuinely app-wide and changes rarely.

Currently there is exactly one such thing: the session.

```tsx
// AuthProvider owns: { status: 'unknown' | 'authenticated' | 'anonymous', logout() }
const { status, logout } = useSession();
```

Everything else stays local. If you are reaching for a store, first ask whether
the state could be a URL param or whether the two components could share a
parent.

---

## Session State — the One Global Concern

Session lifecycle is defined in `design.md` §4.4 and constrains the frontend:

- The session is a `HttpOnly; Secure; SameSite` cookie. **JavaScript cannot and
  must not read it.** `useSession` knows only "the last request succeeded" vs.
  "the last request returned 401".
- **The 7-day idle expiry is sliding, and only user activity extends it.** A
  background poll must not keep a session alive. Concretely: do not add a
  `refetchInterval` to any query, and do not add a "keep-alive" ping. Focus and
  reconnect do not refetch the session; session retry is an explicit user
  action.
- Session lookup has distinct checking, recoverable error, active, anonymous,
  logging-out, and locally-locked states. A network failure is not anonymous.
  Logout hides protected UI immediately; only server confirmation (including a
  401) establishes anonymous. On logout failure, keep the current route locked,
  explain that server revocation is unconfirmed, and offer an explicit retry.
- Increment a session generation at logout start, session-invalidating 401, and
  login start. Requests capture it; stale reads and mutations cannot update
  caches, trigger a new-session logout, or run success/navigation effects.
  Cancel reads with `AbortSignal` and clear non-session query data on logout/401;
  retain the observed `['session']` query. Cancellation, cache removal, and the
  generation guard cover different races and are all required.
- Offline reads and mutations must not pause and silently resume after reconnect.
  They fail in the current interaction; the user explicitly retries. Keep
  mutation retries disabled.
- Do not persist session-derived state to `localStorage`. Any client-side
  "remember me" flag is a second, unsynchronized source of truth that will
  outlive the HttpOnly cookie.

---

## Common Mistakes

1. **Mirroring server data into `useState`.** The mirror goes stale on the next
   mutation. Read from the query.
2. **Treating "expired" as a client-side filter.** Expiry sorting and
   "recently cooked" are computed server-side from authoritative data. A
   client-side `Date.now()` comparison will disagree with the server across a
   timezone and will be wrong at midnight.
3. **Invalidating too little after a deduction.** Forgetting `recommendations`
   leaves the user looking at a recommendation built from stock that no longer
   exists.
4. **An optimistic deduction with no rollback.** If the server rejects the
   write, the inventory list must go back. Always define `onError`.
5. **Adding `refetchInterval` "so the list stays fresh".** It defeats the
   non-polling session rule and drains battery in a kitchen. Refetch on mount
   and after mutation.
6. **A global `isLoading` flag.** Two concurrent queries make it meaningless.
   Each hook returns its own `isPending`.
7. **Storing the OCR draft in a query cache.** The draft is ephemeral and must
   be discarded on cancel; a cache entry would outlive the screen.
8. **Mutating the mock's state in place.** `api.mock` is the default dev data
   source, and TanStack Query's structural sharing compares references: if a
   mutation pushes into the existing array or assigns onto an existing object,
   the returned value is reference-equal to the cached one and the UI does not
   re-render. Every mock write returns a new object/array (`state.items =
   [...state.items, item]`, `{ ...existing, ...patch }`), and `list()` returns a
   copy rather than the internal array.
9. **Letting the mock drift from the backend.** The mock is what `npm run dev`
   and the manual walkthrough run on, so a divergence is not cosmetic — dev
   would show behaviour production does not have. M2 hit this: the mock matched
   ingredient names by substring (`小葱` → `葱`, historical behavior now forbidden) and did not
   auto-create on a miss, while the backend does normalized exact matching and
   auto-creates. The fix is to share the implementation, not to re-describe it:
   `normalizeIngredientName` lives in `src/shared/ingredient-names.ts` and is
   imported by both `src/server/modules/ingredients/service.ts` and
   `src/web/lib/mock.ts`.

## Scenario: Confirmation draft and recommendation context

### 1. Scope / Trigger
Confirmation spans recipe demand, latest stock, HTTP idempotency and results.

### 2. Signatures
`allocateConsumption(recipe: Recipe, items: InventoryItem[])` returns rows and
shortages. DraftRow = { itemId, expectedUnit, prefilled, fromRecipe }.
POST /api/consumption carries UUID idempotencyKey, recipe reference and unique
{ inventoryItemId, quantity, unit } lines, returns ConsumptionEvent. Recommendation
URL uses mode and repeated ingredientIds. No env additions.

### 3. Contracts
Initialize after this mount's inventory fetch. Merge positive known demands by
ingredientId+unit; allocate same-unit batches by actual expiry (past first, null
last, stable id tie). Keep each item once and all matching batches visible/editable.
Unknown/mixed units stay references, never convert. Draft holds IDs/expected
units/quantities; facts come from latest query. Refresh preserves entered amounts.
Changed unit requires explicit recheck and clears amount. One UUID per mounted
intent, including recipe route changes; retries keep key. Show requested versus
actual/zero lines before return. After leaving, current-session invalidation may
run, old navigation may not. Mode/selection live in URL; back refetches facts.

### 4. Validation & Error Matrix
| Condition | Result |
| --- | --- |
| Empty amount | null, skip; all empty gets actionable alert |
| Nonfinite/negative/above-stock | Accessible error, block confirmation |
| Missing stock / changed unit | Block, require recheck/re-entry |
| Same key and payload | Original event, no second deduction |
| Changed payload after response loss | 409 re-entry guidance; never silently change key |
| Concurrent lower stock | Display actual lower/zero amount from event |

### 5. Good/Base/Bad Cases
Base: demand5, batches2+4 allocate2+3. Good: refreshed units require recheck.
Bad: display99 but submit silently clamped4, or navigate after leaving.

### 6. Tests Required
consume-utils tests assert merging/batches/shortages/no conversion. Confirmation
tests assert fresh fetch, clearing/ranges, preserved draft, unit recheck,
replay/conflict/new route key, actual amounts and late response. Recommend tests
assert URL selection/back and stable full/partial sections.

### 7. Wrong vs Correct
Wrong: freeze InventoryItem in draft, pick first batch for every ingredient.
Correct: store intent IDs, derive current facts and allocate unique batch rows.

## Scenario: Session lifecycle and explicit recovery

### 1. Scope / Trigger
Late responses, offline pauses and logout failures can expose obsolete data.

### 2. Signatures
SessionStatus = unknown | error | authenticated | anonymous | loggingOut |
locallyLocked. Context offers login/logout/retrySession/error.
`guardApiBySessionGeneration(client: ApiClient): ApiClient` wraps mock/live.
Read methods accept optional AbortSignal. No new env or persisted session key.

### 3. Contracts
Queries: staleTime0, retry:false, networkMode:always; no interval/focus/reconnect
refetch. Protected hooks enable only when authenticated. Session observer stays,
but lookup latch disables across login/logout/current401 transitions; invalidation
cannot unlock locallyLocked. Explicit retrySession may refetch.
Advance generation at login start/logout start/current401. Guard success and401
against captured generation. Abort reads, cancel queries and remove non-session
data: separate protections. HTTP signals current401 before parsing even non-JSON
proxy bodies; exclude login credential401. Offline guard rejects before invoking
mock/live adapters. Mutations never auto-retry or pause for reconnect.
TanStack may resume a delayed retry on focus even with refetchOnWindowFocus:false;
retry:false prevents background renewal, not only reconnect refetch disabling.

### 4. Validation & Error Matrix
| Condition | Result |
| --- | --- |
| Initial session network/500 | error and retry, never anonymous/infinite loading |
| Logout start | Hide protected UI, loggingOut |
| Logout success/current401 | anonymous, sensitive cache removal |
| Logout network/500 | locallyLocked, revocation unconfirmed, explicit retry |
| Old-generation success/401 | Suppress before cache/navigation/new-session logout |
| Offline call | Immediate actionable error; no queued adapter work |

### 5. Good/Base/Bad Cases
Base: user retries failed lookup. Good: failed logout stays locked through
invalidation/reconnect. Bad: claim revoked cookie after network failure; refresh
may still authenticate via HttpOnly cookie.

### 6. Tests Required
App/useSession/client/http/session-boundary tests use deferred responses, real
hooks/guard with stubbed HTTP, onlineManager/focusManager and abort signals.
Assert observer retained, cache cleared, disabled reads while locked, no focus/
reconnect retry, old success/401 has no callbacks/invalidation/new-session logout,
and explicit logout retry recovers. Include mock offline suppression.

### 7. Wrong vs Correct
Wrong: queryClient.clear or logout catch→anonymous; one automatic retry with only
reconnect refetch disabled. Correct: retained observer, locked/error states,
abort+generation+cache removal, retry:false and explicit user recovery.
