# Generated Assets

> Build-time artifacts the runtime reads, and the rules that keep them honest.

---

## What Is Generated

| Artifact | Producer | Consumer at runtime |
|---|---|---|
| `src/server/data/recipes.json` | `scripts/import-howtocook.mjs` | `modules/recipes/seed.ts` |

Everything else under `src/server/` is authored source. `db/migrations/*.sql`
are hand-written, not generated — never regenerate them.

The seed is produced by a **build-time** conversion, not a runtime parse
(`design.md` §3.2): the parse runs once, the runtime reads JSON.

```bash
git clone https://github.com/Anduin2017/HowToCook.git vendor/HowToCook
node scripts/import-howtocook.mjs --source vendor/HowToCook
```

The cloned source repo is **not** vendored (1.6M / 373 files of noise); only the
JSON product is. `/vendor/` is gitignored for that reason.

---

## Rules

1. **The artifact is committed.** It is an input to the image, not a build
   cache. A fresh clone must be able to `npm run build` without network access
   or the upstream repo.
2. **The generator is deterministic.** Same input ⇒ byte-identical output.
   No `Date.now()`, no `new Date().toISOString()`, no `Math.random()`, no
   locale-dependent sort. Provenance lives in the pinned `SOURCE_COMMIT`
   constant, not in a generation timestamp.
3. **`.gitignore` patterns are anchored.** A bare `data/` matches at any depth
   and silently swallows `src/server/data/`. Deployment volumes are written
   `/data/` and `/backups/` for exactly this reason. Any new ignore pattern for
   a top-level directory starts with `/`.
4. **The build asserts the artifact is non-empty.** `scripts/copy-runtime-assets.mjs`
   throws when `recipes.json` has zero recipes. An empty seed must fail the
   build, not ship an image whose recommendations are permanently empty
   (`design.md` §9: tell the user, never degrade silently).
5. **Regeneration is a reviewable diff.** The JSON is pretty-printed and sorted
   by a stable key, so a source bump shows up as a readable change.

---

## The HowToCook Generator

`scripts/import-howtocook.mjs` parses Markdown into the internal `RecipeImportInput`
shape. It shares the write path with manual entry and JSON import — only the
parser differs (`design.md` §3.1).

Parser contract, all of it learned from the 372-recipe corpus:

- Sections are fixed: `必备原料和工具` / `计算` / `操作`; `附加内容` is dropped.
- List markers `-`, `*`, `+` must all be handled.
- Steps are an **ordered** list (`1.` `2.`); indented `-` children merge into the
  parent step. Parsing only `-` lines loses ~90% of steps.
- Calculation lines appear as both `名称 = 数量 单位` and `名称 数量 单位`.
- Chinese numerals (`两`, `半`, `十二`) and ranges (`6-15 g`) are accepted.
- **Unparseable quantities are not dropped**: `sourceQuantity`/`sourceUnit`
  become `null` and `rawText` keeps the original line. The "different units are
  reference only" rule already permits this.
- Tool rows are flagged `isTool` (shown in the recipe, skipped by matching).
- Images are always `null` in v1.0; the field is kept.

**The generator creates no `ingredients` rows.** Recipe-side name resolution is
read-only (`resolveIngredientByName`); unmatched ingredients keep
`ingredient_id = null` and surface as `缺少食材`. Importing would otherwise
inject ~1000 names into a vocabulary the user never chose
(`design.md` §5.2, `modules/ingredients/service.ts`).

---

## Checklist

- [ ] A generated artifact is committed and reproducible from a clean clone
- [ ] The generator has no clock, randomness, or locale-dependent ordering
- [ ] New `.gitignore` directory patterns are anchored to the repo root
- [ ] The build fails loudly when a required generated artifact is empty
- [ ] An import path never creates `ingredients` rows it did not come from the user
