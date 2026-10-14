# Frontend Development Guidelines

> Conventions for the React PWA in `src/web/`.

---

## Stack

**Version snapshot: 2026-09-30 (npm `latest`).** These are the pinned versions for
`package.json` — write them exactly, do not use `^` ranges for the majors below.
They were read from the npm registry in one pass, not resolved by an installer;
the first `npm install` in the scaffold step is what proves the set is
co-installable, and any conflict is fixed there and reflected back here.

| Concern | Choice | Pin |
|---|---|---|
| Runtime | Node.js | 22 LTS |
| UI | React | `react@19.3.0`, `react-dom@19.3.0` |
| Build | Vite | `vite@8.3.4`, `@vitejs/plugin-react@6.1.2` |
| Language | TypeScript (strict) | `typescript@7.0.2` |
| Styling | Tailwind CSS v4 (CSS-first `@theme`) | `tailwindcss@4.3.3`, `@tailwindcss/vite@4.3.3` |
| Server state | TanStack Query | `@tanstack/react-query@5.104.2` |
| Routing | React Router | `react-router@8.4.0` |
| Validation | Zod | `zod@4.6.7` |
| PWA | Vite PWA plugin | `vite-plugin-pwa@2.0.0` |
| Tests | Vitest + Testing Library | `vitest@5.0.4`, `@testing-library/react@16.3.3`, `@testing-library/jest-dom@7.0.1`, `@testing-library/user-event@14.6.8`, `jsdom@30.1.2` |
| Types | `@types/*` | `@types/react@19.3.0`, `@types/react-dom@19.3.0`, `@types/node@26.6.5` |
| Lint / format | ESLint + Prettier | `eslint@10.12.0`, `typescript-eslint@8.71.2`, `eslint-plugin-react-hooks@7.1.1`, `eslint-plugin-react-refresh@0.5.7`, `prettier@3.9.10` |

The lockfile is the final authority. This table exists so the intended versions
are reviewable in the spec, not only in `package-lock.json`.

**Dependencies are kept deliberately small.** Before adding one, check whether
the standard platform already does the job. A five-screen app that pulls in a
component library, a form library, and a state library has more surface area
than product.

---

## The Two Non-Negotiables

These come from `design.md` and `prd.md` and are not style preferences:

1. **Prototype and product are the same code.** There is no separate design
   implementation to keep in sync. Changing the prototype means editing
   `src/web/screens/`. Mock and live data differ only in `src/web/api/`.
2. **No client-side cache of stock, session, or recipe text.** A stale stock
   number produces a wrong recommendation, which is the one failure the product
   cannot tolerate. See `state-management.md` for the concrete rules.

---

## Guidelines Index

| Guide | Description |
|---|---|
| [Directory Structure](./directory-structure.md) | Module organization, file layout, feature boundaries |
| [Component Guidelines](./component-guidelines.md) | Component patterns, props, `theme.css` tokens, accessibility |
| [Hook Guidelines](./hook-guidelines.md) | Custom hooks, query/mutation patterns, browser APIs |
| [State Management](./state-management.md) | Server vs. local vs. URL state, cache invalidation, session |
| [Type Safety](./type-safety.md) | Zod-first DTO contract, date handling, type organization |
| [Quality Guidelines](./quality-guidelines.md) | Lint, tests, forbidden patterns, manual device checks |

---

## Fast Reference

**Data flow** — one direction, validated once at each boundary:

```text
screen → hook → api (mock | http) → Zod parse → typed DTO → render
```

**Where things live**

| You are writing… | It goes in |
|---|---|
| A route the user can navigate to | `src/web/screens/<feature>/` |
| A reusable, data-free piece of UI | `src/web/components/` |
| Stateful client logic shared by screens | `src/web/hooks/` |
| A DTO shape or validation rule | `src/shared/schemas.ts` |
| A colour, spacing, radius, or font value | `src/web/theme.css` |

**Before you commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

Plus the device checks in `quality-guidelines.md` for any UI change.

---

## Deliberate Deviations From Common Practice

Recorded so they are not "fixed" by a future contributor:

| Deviation | Reason |
|---|---|
| `staleTime: 0` everywhere | A cached stock answer is a wrong recommendation (`design.md` §4.4) |
| No optimistic update on deduction by default | Risk of a double-deducted inventory outweighs a slightly slower confirm |
| No session keep-alive polling | The 7-day idle expiry is sliding on *user* activity only; polling must not extend it |
| Tailwind v4 tokens instead of a component library | Five screens; the token file is smaller than any library's theme override |
| No global store | Nothing requires it yet; adding one now would be speculative |
| Raw HTML prototype retained in the task folder | It documents visual intent; it is not built or served |

---

## Related Specs

- `../backend/` — Fastify API, SQLite, migrations, error envelope
- `../guides/cross-layer-thinking-guide.md` — data-flow boundaries
- `.trellis/tasks/09-29-wfd-product-planning/design.md` §2.1 — prototype-as-frontend decision
- `.trellis/tasks/09-29-wfd-product-planning/prd.md` — the behaviours being implemented
