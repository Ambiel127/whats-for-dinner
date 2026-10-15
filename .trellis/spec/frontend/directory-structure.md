# Directory Structure

> How frontend code is organized in this project.

---

## Overview

The frontend is the React PWA under `src/web/`. It is the **only** UI codebase:
the throwaway HTML prototype under `.trellis/tasks/*/prototype/` is a design
reference, not a build target.

Hard rules:

- `screens/` may import from `components/`, `hooks/`, `lib/`, `shared/`.
- `screens/` must **not** import from another screen.
- `components/` must not import from `screens/` and must not call `fetch`
  directly. Data arrives through props or through a hook passed in by a screen.
- Only `src/web/lib/` knows whether data comes from mocks or the network.
  No other file may read `import.meta.env.VITE_API_MODE`.

---

## Directory Layout

```text
src/
├── web/                          # React PWA (Vite root)
│   ├── index.html
│   ├── main.tsx                  # mounts <App/>, installs providers
│   ├── App.tsx                   # router + layout shell
│   ├── theme.css                 # Tailwind v4 @theme — the ONLY token source
│   ├── lib/
│   │   ├── client.ts             # interfaces: AuthApi, InventoryApi, RecipeApi, ConsumptionApi, OcrApi
│   │   ├── http.ts               # same-origin JSON implementation
│   │   ├── mock.ts               # in-memory implementation for prototype work
│   │   ├── fixtures.ts           # mock seed data (never reachable in a live build)
│   │   └── index.ts              # selects mock or http, exports the api object
│   ├── screens/                  # route-level components
│   │   ├── auth/LoginScreen.tsx
│   │   ├── inventory/InventoryListScreen.tsx
│   │   ├── inventory/InventoryFormScreen.tsx
│   │   ├── inventory/LabelCaptureScreen.tsx
│   │   ├── recipes/RecipeDetailScreen.tsx
│   │   ├── recommend/RecommendScreen.tsx
│   │   ├── consume/ConsumeConfirmScreen.tsx
│   │   └── consume/ConsumeHistoryScreen.tsx
│   ├── components/               # reusable presentational pieces
│   │   ├── AppShell.tsx
│   │   ├── BottomNav.tsx
│   │   ├── SegmentedTabs.tsx
│   │   ├── RecipeCard.tsx
│   │   ├── IngredientRow.tsx
│   │   ├── QuantityStepper.tsx
│   │   ├── StatusBadge.tsx
│   │   ├── EmptyState.tsx
│   │   └── ErrorNotice.tsx
│   └── hooks/                    # shared hooks, one export per file
│       ├── useSession.ts
│       ├── useInventory.ts
│       ├── useRecommendations.ts
│       └── useConsume.ts
├── server/                       # Fastify API (see backend spec)
└── shared/
    ├── schemas.ts                # Zod schemas — single source of truth for DTOs
    └── types.ts                  # z.infer re-exports used by web and server
```

---

## Module Organization

Organize by **user-facing feature**, not by technical kind. A feature that needs
a list, a form, and a confirmation gets three screens in one folder, not one
"forms" folder.

Screens are thin: they read route params, call hooks, compose components, and
handle navigation. Business rules (what counts as expiring, what may be
deducted) belong in `src/server` or in `src/shared`, never in a screen.

```tsx
// screens/inventory/InventoryListScreen.tsx
export function InventoryListScreen() {
  const { data, isPending, error } = useInventory();

  if (isPending) return <ScreenSkeleton />;
  if (error) return <ErrorNotice error={error} retry={...} />;
  if (data.length === 0) return <EmptyState title="还没有库存" action={...} />;

  return <InventoryList items={data} />;
}
```

---

## Naming Conventions

| Kind | Rule | Example |
|---|---|---|
| React component file | `PascalCase.tsx`, matches the exported component name | `RecipeCard.tsx` |
| Hook file | `camelCase.ts`, matches the exported hook | `useInventory.ts` |
| Screen component | `<Feature><Role>Screen` | `InventoryFormScreen` |
| Any other TS module | `kebab-case.ts` | `parse-expiry.ts` |
| Directory | `kebab-case` | `src/web/lib/` |
| Route path constant | `SCREAMING_SNAKE` | `ROUTES.recipeDetail` |
| Test file | same name + `.test.ts(x)`, next to the subject | `useInventory.test.ts` |

Exports are **named**, never default. A default export makes rename-refactors
silent and makes imports inconsistent across the codebase.

---

## Where Does New Code Go?

1. Is it a route the user navigates to? → `screens/<feature>/`
2. Is it reused by two or more screens and has no data access? → `components/`
3. Does it wrap server state, browser APIs, or a subscription? → `hooks/`
4. Is it a DTO shape or validation rule? → `src/shared/schemas.ts`
5. Is it a pure function with no React? → `src/shared/` (if both sides need it)
   or a `*-utils.ts` next to its only consumer.
6. Is it styling? → a semantic token in `theme.css`, then a Tailwind class.

If the answer is "a new top-level directory", stop and check with the user
first — the layout above is deliberately flat.
