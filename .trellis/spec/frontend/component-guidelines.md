# Component Guidelines

> How components are built in this project.

---

## Overview

Mobile-first, single-user, five screens. The component set is deliberately
small. Prefer composing existing primitives over adding a new component; a new
shared component needs at least two real call sites.

The reference for visual language is the static prototype at
`.trellis/tasks/09-29-wfd-product-planning/prototype/wfd-prototype-v1.html`.
That file is a **spec of intent** (spacing rhythm, badge semantics, card
density), not code to copy. Its values get promoted into `theme.css` tokens and
its markup is rewritten as React.

---

## Component Structure

One component per file, named export, no default export.

```tsx
// components/RecipeCard.tsx
import type { Recommendation } from '../../shared/types';

type Props = {
  recommendation: Recommendation;
  onOpen: (recipeId: string) => void;
};

export function RecipeCard({ recommendation, onOpen }: Props) {
  // hooks first, then derived values, then early returns, then JSX
}
```

Order inside the file: imports → `type Props` → component → local sub-components
(only if used nowhere else).

Rules:

- Props type is a local `type Props`, not an inline object literal in the
  signature — it keeps the diff readable and lets you export it when a test
  needs it.
- No `React.FC`. It adds `children` implicitly and obscures the actual props.
- No `React.memo` / `useMemo` / `useCallback` by default. Add them only with a
  measured render problem; a five-screen app rarely has one.
- `children` over configuration props. `<Card>{content}</Card>` beats
  `<Card content={content} variant="dense" />` once there are two variants.
- A component either owns state or is presentational, not both. If it fetches,
  it is a screen or a hook consumer; if it only renders, it takes props.

---

## Props Conventions

- Boolean props read as adjectives: `disabled`, `selected`, `busy` — not
  `isDisabled`.
- Handlers are `on<Event>`: `onOpen`, `onConfirm`, `onQuantityChange`. The
  component never names its own handler prop after what it does internally.
- Discriminated unions for variants instead of parallel booleans:

```tsx
type Props =
  | { kind: 'full'; recipe: Recipe }
  | { kind: 'partial'; recipe: Recipe; missing: string[] };
```

- Never pass the whole `api` object down. Pass the data the component renders.

---

## Styling Patterns

**Tailwind utility classes only, driven by semantic tokens.** No CSS Modules,
no `styled-components`, no inline `style` except for one-off dynamic values
that cannot be expressed as a class (e.g. a computed `--stepper-width`).

`src/web/theme.css` is the single source of truth for every value. Tailwind v4
reads it via `@theme` and generates the utilities, so a token is both the CSS
variable and the class name.

```css
/* src/web/theme.css */
@import "tailwindcss";

@theme {
  /* Surfaces */
  --color-canvas: #EDEDEB;
  --color-surface: #FFFFFF;
  --color-border: #E6E6E6;
  --color-border-strong: #DCDCDA;

  /* Text */
  --color-ink: #1A1A1A;
  --color-ink-muted: #767676;
  --color-ink-faint: #ADADAD;

  /* Brand */
  --color-brand: #E8590C;
  --color-brand-soft: #FFF0E6;

  /* Status semantics — used by StatusBadge, never by ad-hoc classes */
  --color-ok: #2F9E44;
  --color-ok-soft: #EBFBEE;
  --color-miss: #E03131;
  --color-miss-soft: #FFF5F5;
  --color-soon: #E8590C;
  --color-soon-soft: #FFF4E6;
  --color-neutral-soft: #F1F3F5;
  --color-info: #1971C2;
  --color-info-soft: #E7F5FF;

  /* Shape */
  --radius-card: 14px;
  --radius-control: 12px;
  --radius-chip: 20px;
}
```

Usage — semantic names only:

```tsx
<div className="rounded-card border border-border bg-surface p-4">
  <StatusBadge tone="soon">2 件临期</StatusBadge>
</div>
```

Forbidden: `bg-[#E8590C]`, `text-orange-600`, `p-[14px]`. A raw value in a
component is a token that escaped review. If the value you want does not exist,
add a token — that is a one-line diff that lands everywhere at once.

Status colors are **semantic, not decorative**: `--color-soon` means "expiring
soon", `--color-miss` means "ingredient not in stock". Do not reuse them for
branding or emphasis.

---

## Accessibility

These are requirements, not polish. The app is used one-handed, in a kitchen,
on a phone.

- **Touch targets ≥ 44×44 px.** Icon buttons need padding, not just a larger
  glyph.
- **Every control has an accessible name.** Icon-only buttons need `aria-label`
  in zh-CN (`aria-label="返回"`, not `"back"`).
- **Focus is always visible.** Never `outline: none` without a visible
  replacement; the desktop breakpoint is a real usage mode.
- **Status is never colour-only.** A badge that is orange must also say
  `临期`; red must also say `缺少`. Colour-blind users and bright kitchen
  lighting both defeat colour-only encoding.
- **Errors are announced.** Validation and submit failures render in a
  container with `role="alert"`, not just a red border.
- **Destructive and irreversible actions confirm.** Deleting a never-consumed
  item and confirming a deduction both go through an explicit confirm step.
  Undo stays available after deduction.
- **Respect `prefers-reduced-motion`.** No transition is required for
  comprehension.

---

## Common Mistakes

1. **Hardcoding a colour from the prototype.** The prototype's `#E8590C` is
   `--color-brand`. Copying the hex forks the theme.
2. **A component that fetches.** If `RecipeCard` calls `useRecipe`, it can no
   longer be rendered in a test without a network mock, and it duplicates the
   parent's loading state. Fetch in the screen, pass data down.
3. **Booleans that multiply.** `isFull && !isPartial && showMissing` is three
   states encoded in three booleans, four of which are invalid. Use one union.
4. **Adding a `variant` prop for a single caller.** Inline the variation at the
   call site until a second caller appears.
5. **`outline: none` to make focus "look cleaner".** It removes keyboard
   usability and is a review blocker.
6. **Assuming desktop layout implies mobile.** Verify on a real iPhone, not the
   browser's responsive emulator — safe-area insets and `dvh` do not reproduce
   there.

## Quantity editing
Report number or null, support clearing, never silently clamp typed input. Nonfinite, negative or above-stock quantities block confirmation with an accessible error.
