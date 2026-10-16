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

**Optimistic updates are opt-in per mutation, not a default.** They are
appropriate where the server is expected to always succeed and the latency is
user-visible: recording a deduction. They are not appropriate for OCR
submission or login.

**`staleTime` is 0.** This is a deliberate deviation from the usual
single-page-app default, required by
`design.md` §4.4: the PWA must not serve a cached answer about stock, session,
or recipe text, because a stale stock number directly produces a wrong
recommendation. Always refetch on mount.

**The service worker must not cache API responses.** Precache the app shell and
static assets only. A cached `GET /api/inventory` surviving a deduction is the
exact failure this rule exists to prevent.

**Retry only idempotent reads.** Set `retry: 1` on queries. Never auto-retry a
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
  `refetchInterval` to any query, and do not add a "keep-alive" ping. When a
  request 401s, `useSession` flips to `anonymous` and the router shows the login
  screen.
- Do not persist session-derived state to `localStorage`. Any client-side
  "remember me" flag is a second, unsynchronized source of truth that will
  outlive the cookie.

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
   ingredient names by substring (`小葱` → `葱`, an M3 feature) and did not
   auto-create on a miss, while the backend does normalized exact matching and
   auto-creates. The fix is to share the implementation, not to re-describe it:
   `normalizeIngredientName` lives in `src/shared/ingredient-names.ts` and is
   imported by both `src/server/modules/ingredients/service.ts` and
   `src/web/lib/mock.ts`.
