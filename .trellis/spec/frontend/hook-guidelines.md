# Hook Guidelines

> Custom hooks, data fetching, and browser API integration.

---

## Overview

A custom hook exists to name a reusable piece of **stateful** logic. It is not
a place to put a function that happens to be called from a component — pure
functions belong in `src/shared/` or a `*-utils.ts`.

Three legitimate reasons to write a hook here:

1. Wrapping a TanStack Query call so screens share the query key and options.
2. Wrapping a browser API with lifecycle (`useSession`, `useObjectUrl`).
3. Coordinating several `useState` values that must move together and whose
   invariants would otherwise be re-implemented per screen.

If none applies, inline the logic.

---

## File and Naming Conventions

- One hook per file, filename matches the hook: `useInventory.ts`.
- Hooks are named `use<Thing>` and return an **object**, not an array, once they
  return more than two values.

```ts
// good — callers read by name, order does not matter
return { items, isPending, error, refetch };

// fragile — a caller that wants only `error` must still destructure position 2
return [items, isPending, error];
```

- Read hooks (`use*Query`) and write hooks (`use*Mutation`) are separate. Do
  not return both from one hook: the loading semantics differ.

---

## Query Hook Pattern

Query hooks exist so the query key and options live in one place. A screen that
writes its own `queryKey` will eventually disagree with the invalidation in a
mutation.

```tsx
// hooks/useInventory.ts
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';
import { useSession } from './useSession';

export function useInventory() {
  const { status } = useSession();
  return useQuery({
    queryKey: ['inventory'],
    queryFn: ({ signal }) => api.inventory.list(signal),
    enabled: status === 'authenticated',
    networkMode: 'always',
    staleTime: 0,        // design.md §4.4 — never serve a cached stock answer
    retry: false,        // explicit retry prevents paused background recovery
  });
}
```

```tsx
// hooks/useRecommendations.ts
export function useRecommendations(
  mode: 'expiring' | 'manual',
  ingredientIds: string[],
) {
  const { status } = useSession();
  return useQuery({
    queryKey: ['recommendations', { mode, ingredientIds: [...ingredientIds].sort() }],
    queryFn: ({ signal }) => api.recipe.recommend({ mode, ingredientIds }, signal),
    retry: false,
    networkMode: 'always',
    enabled: status === 'authenticated' && (mode === 'expiring' || ingredientIds.length > 0),
  });
}
```

Note the sorted array in the key: an unsorted array makes
`['a','b']` and `['b','a']` two cache entries for one logical query.

---

## Mutation Hook Pattern

```tsx
// hooks/useConsume.ts
export function useConfirmConsumption() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ConsumptionInput) => api.consumption.confirm(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory'] });
      qc.invalidateQueries({ queryKey: ['consumption'] });
      qc.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
}
```

Mutation hooks **never auto-retry**. They never hide their error: the caller
renders it and offers an explicit retry the user taps.

Confirmation requires a UUID `ConsumptionInput.idempotencyKey`. The confirmation
screen owns one key for its mounted intent, not the mutation hook: rerenders and
manual retries keep it, and entering a new confirmation creates a new key. Never
generate the key inside `mutationFn` or the submit handler. HTTP forwards it
unchanged; mock and server replay the same key/payload without deducting again,
including after undo. Reusing a key for changed input is a 409, not a new intent.
Button disabling and `retry: false` supplement but do not replace durable backend
idempotency. Full validation, persistence and examples are in
`../backend/database-guidelines.md` → “Actual deductions and durable confirmation
idempotency”.

---

## Browser API Hooks

Wrap lifecycle and cleanup inside the hook so no screen has to remember it.

```tsx
// hooks/useObjectUrl.ts — preview a captured label without uploading it
export function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}
```

This matters for the OCR flow specifically: the label preview is an object URL
that must be revoked when the screen unmounts, and the file itself must never be
written to persistent storage. Leaking an object URL leaks the image into memory
for the tab's lifetime.

---

## Server Response Mapping

Mapping belongs in `api/http.ts`, not in hooks or components. A hook returns
DTO shapes from `src/shared/schemas.ts` verbatim.

If a screen needs a derived view (e.g. "items expiring within 3 days"), compute
it during render from the DTO, or add a selector next to the hook — do not
change the DTO. `expiringInDays` and `isExpired` are already computed
server-side in the recommendation payload precisely so the client does not
re-derive dates.

---

## Common Mistakes

1. **A hook that returns JSX.** That is a component; name it one and put it in
   `components/`.
2. **Duplicating a query key.** If a screen writes `queryKey: ['inventory']`
   itself, a future rename of the key silently stops invalidating it. Route all
   reads through the hook.
3. **`useEffect` that syncs state to props.** Derived state is computed, not
   stored. This is the same rule as `state-management.md`, and it is the most
   frequent review finding.
4. **`useEffect` used as a data-fetch trigger.** That is what `useQuery` is for;
   a manual effect loses caching, deduplication, and cancellation.
5. **A hook whose dependency array is a fresh object or array literal.** It runs
   on every render. Depend on the primitive fields.
6. **Reading `import.meta.env.VITE_API_MODE` in a hook.** The mode is resolved
   once in `api/index.ts`; a hook that branches on it will ship a mock-only
   path.
7. **Forgetting cleanup for a subscription or object URL.** The OCR preview and
   any `AbortController` must be released on unmount.

Session transitions and offline/generation behavior follow the seven-section
contract in `state-management.md` → Session lifecycle and explicit recovery.
QueryClient disables focus/reconnect refetch globally; read hooks do not override it.
