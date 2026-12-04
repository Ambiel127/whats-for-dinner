# Dependency security audit — 2026-12-03

## Scope and evidence

This closes the previous dependency agent's unfinished documentation and verification, not the remaining dependency security blockers. Current authorization is the delegated dependency task; the older planning-only wording in task artifacts is historical.

- Baseline: `package.json` and `package-lock.json` from HEAD `23af79a543b51827a05c1e4261005b15a4fc12d3`, extracted with `git show` to an isolated temporary directory. No baseline installation, source checkout/reset, staging or real database access.
- After: the current working-tree manifest/lock, after restoring React and ReactDOM to `19.3.0`. Existing security upgrades from the previous agent were retained.
- Environment: Windows x64, Node `22.22.1`, npm `10.9.4`. Network work followed the loaded web-access skill. Each audit explicitly selected `https://registry.npmjs.org`; no credentials or production environment files were read.
- Exactly one full and one production audit per final/baseline lock were obtained in this continuation to recover the missing advisory evidence. These confirm the handoff counts, rather than treating older counts as current. Each returned exit 1 because vulnerabilities remain; none was an audit transport failure.
- Raw audit JSON and the two baseline files are temporary evidence under `C:\Users\watone\AppData\Local\Temp\wfd-dependency-evidence-zofb54`. This Markdown preserves the relevant facts without depending on temporary-file retention.
- Commands: `npm audit --json --registry=https://registry.npmjs.org` and the same with `--omit=dev`. No `audit fix`, force/legacy-peer-deps install, overrides or major upgrades were used.

## Before / after

Counts are vulnerable package nodes reported by npm, including propagated dependency findings, not counts of distinct advisories or proven application exploits.

| Scope | Baseline | Final working tree |
| --- | --- | --- |
| Production (`--omit=dev`) | 4: 1 high, 3 moderate | 2 moderate |
| All dependencies | 18: 1 critical, 2 high, 14 moderate, 1 low | 4 moderate |

Baseline production packages: `react-router` (high), `fast-uri`, `glob`, `minimatch` (moderate). Final production packages: `glob`, `minimatch` (moderate). Final complete audit additionally contains propagated `workbox-build` and `vite-plugin-pwa` findings, both moderate.

Baseline complete-audit package list: `@eslint/config-array`, `@typescript-eslint/eslint-plugin`, `@typescript-eslint/parser`, `@typescript-eslint/type-utils`, `@typescript-eslint/typescript-estree`, `@typescript-eslint/utils`, `cross-spawn`, `eslint`, `fast-uri`, `glob`, `minimatch`, `react-router`, `serialize-javascript`, `terser`, `typescript-eslint`, `undici`, `vite-plugin-pwa`, `workbox-build`.

## Versions and rationale

| Package / position | Baseline → final | Reason / result |
| --- | --- | --- |
| `react-router` (direct production) | 8.4.0 → 8.5.3 | Same-major fixed minor; both reported high advisories affect 8.x before 8.5.1; absent from final audit |
| `eslint` (direct development) | 10.12.0 → 10.16.0 | Same-major minor; dependency chain now uses minimatch 11.0.10; absent from final audit |
| `typescript-eslint` and its coordinated packages (development) | 8.71.2 → 8.73.0 | Same-major minor; nested typescript-estree resolves minimatch 11.0.10; absent from final audit |
| `@eslint/config-array` (development) | 0.23.5 → 0.23.7 | Necessary ESLint dependency resolution; minimatch ^11.0.5 |
| `cross-spawn` (development) | 7.0.6 → 7.1.2 | Removes critical Windows batch-command-injection finding |
| `fast-uri` (production) | 4.2.2 → 4.2.4 | Removes applicable 4.x URI-normalization findings |
| `ajv/node_modules/fast-uri` (production) | 3.1.8 → 3.1.9 | Removes applicable 3.x URI-normalization findings |
| `glob` (production via static) | 13.0.6 → 13.0.7 | Removes cancellation advisory on this node; another glob advisory and minimatch dependency findings remain |
| `undici` (development) | 8.11.2 → 8.14.0 | Removes the reported 8.x advisories with fixed boundary 8.12.2 |
| `terser` (development) | 5.51.2 → 5.51.4 | Removes source-map disclosure finding; fixed boundary 5.51.3 |
| `serialize-javascript` (development) | 7.1.2 → 7.1.4 | Removes serialization XSS finding; fixed boundary 7.1.3 |
| `react` / `react-dom` | 19.3.0 → 19.3.0 | Previous agent's unnecessary 19.3.1 change reverted as a pair |
| root `minimatch` (shared production/development) | 10.2.6 → 10.2.6 | Unresolved; parent constraints remain on major 10 |
| Workbox nested `glob` | 11.1.0 → 11.1.0 | Unresolved; workbox-build requires ^11.0.1 |
| `workbox-build` / `vite-plugin-pwa` | 7.4.1 / 2.0.0 → unchanged | Unresolved propagated findings; no unauthorized major transition |

The prior lock update also moves `@typescript-eslint/eslint-plugin`'s nested `ignore` from 7.0.12 to 7.0.17 as a dependency-resolution consequence. Both TypeScript compiler aliases and their roles remain unchanged. Manifest changes relative to HEAD are limited to the router, ESLint and typescript-eslint pins; the lock retains their required transitive resolutions. Historical spec version snapshots are not claims that these older versions are security approved; both indexes explicitly designate the lockfile as authority.

### React peer verification

Before writing, inspected the existing lock and installed peer declarations. Official-registry `npm view` then confirmed:

- `react-router@8.5.3`: React/ReactDOM `>=19.2.7`, type packages `>=19.2.0`, Node `>=22.22.0`.
- `react-dom@19.3.0`: React `^19.3.0`; scheduler `^0.28.0`.
- Existing TanStack Query accepts React `^18 || ^19`; Testing Library accepts React/ReactDOM `^18.0.0 || ^19.0.0`.

Ran `npm install --save-exact react@19.3.0 react-dom@19.3.0 --ignore-scripts --no-audit --registry=https://registry.npmjs.org`: exit 0, exactly two installed packages changed. npm printed transient ERESOLVE warnings referring to the outgoing react-dom@19.3.1 peer, plus the engine warnings below. Final `npm ls react react-dom react-router --all` and `npm ls --all --json` both exit 0; installed React/ReactDOM are 19.3.0 and router is 8.5.3. No peer bypass was required.

## Advisory inventory

The following IDs and affected ranges come from the official-registry audit JSON. Range boundaries describe the advisory, not a claim that every application use exercises it. GHSA links are the original advisory records.

| Package | Advisory | Affected range / status |
| --- | --- | --- |
| react-router | [GHSA-2rq8-3rm6-2w8f](https://github.com/advisories/GHSA-2rq8-3rm6-2w8f): SSR route-manifest expansion DoS | >=8.0.0 <8.5.1; final 8.5.3 clear |
| react-router | [GHSA-qhgm-jj2j-75wj](https://github.com/advisories/GHSA-qhgm-jj2j-75wj): vendored turbo-stream prototype pollution | >=8.0.0 <8.5.1; final 8.5.3 clear |
| cross-spawn | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m): Windows batch command injection | >=7.0.0 <7.1.0; final 7.1.2 clear |
| fast-uri | [GHSA-w74x-v6f9-j3xg](https://github.com/advisories/GHSA-w74x-v6f9-j3xg): encoded scheme spoofing | >=3.0.0 <3.1.9 and >=4.0.0 <4.2.3; both final nodes clear |
| fast-uri | [GHSA-xhq7-xmqj-769h](https://github.com/advisories/GHSA-xhq7-xmqj-769h): relative-path equivalence | Same affected ranges as scheme spoofing; both final nodes clear |
| fast-uri | [GHSA-wjr9-j795-jxcr](https://github.com/advisories/GHSA-wjr9-j795-jxcr): host canonicalization confusion | >=3.1.3 <3.1.9 and >=4.0.1 <4.2.3; both final nodes clear |
| fast-uri | [GHSA-333x-w4r6-6crp](https://github.com/advisories/GHSA-333x-w4r6-6crp): suffix colon scheme injection | >=3.0.0 <3.1.9 and >=4.0.0 <4.2.3; both final nodes clear |
| serialize-javascript | [GHSA-m5mm-p8h7-m29v](https://github.com/advisories/GHSA-m5mm-p8h7-m29v): function-body serialization XSS | <7.1.3; final 7.1.4 clear |
| terser | [GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44): sourcesContent disclosure | >=5.0.0 <5.51.3; final 5.51.4 clear |
| undici | [GHSA-4qv8-2p9j-2685](https://github.com/advisories/GHSA-4qv8-2p9j-2685): EventSource memory DoS | >=8.0.0 <8.12.2; final 8.14.0 clear |
| undici | [GHSA-f72v-6w45-q472](https://github.com/advisories/GHSA-f72v-6w45-q472): SRI algorithm case bypass | >=8.0.0 <8.12.2; final clear |
| undici | [GHSA-xjj6-f33q-929c](https://github.com/advisories/GHSA-xjj6-f33q-929c): excessive content-encodings DoS | >=8.0.0 <8.12.2; final clear |
| undici | [GHSA-4w7w-5xrc-9h26](https://github.com/advisories/GHSA-4w7w-5xrc-9h26): cross-origin redirect cache disclosure | >=8.0.0 <8.12.2; final clear |
| undici | [GHSA-2m5v-pch6-74hx](https://github.com/advisories/GHSA-2m5v-pch6-74hx): dropped TLS options | >=8.0.0 <8.12.2; final clear |
| undici | [GHSA-qrxm-fqhp-jwvm](https://github.com/advisories/GHSA-qrxm-fqhp-jwvm): TLS renegotiation DoS | >=8.0.0 <8.12.2; final clear |
| undici | [GHSA-9fm3-97px-rjf6](https://github.com/advisories/GHSA-9fm3-97px-rjf6): automatic PONG buffering | >=8.0.0 <8.12.2; final clear |
| undici | [GHSA-55wc-3pg8-jfw6](https://github.com/advisories/GHSA-55wc-3pg8-jfw6): decompression exception DoS | >=8.0.0 <8.12.2; final clear |
| glob | [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4): AbortSignal bypass permits traversal after timeout | >=9.0.0 <13.0.7; production 13.0.7 clear, Workbox 11.1.0 still affected |
| glob | [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c): ignore brace expansion limit missing | >=13.0.5 <=14.0.5; production 13.0.7 remains affected; patched 14.0.6 |
| minimatch | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249): globparts amplification DoS | >=7.0.0 <11.0.1; root 10.2.6 remains affected |
| minimatch | [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4): escape() literal-matching violation | >=7.4.0 <=11.0.7; root 10.2.6 remains affected; patched 11.0.8 |

ESLint/config-array/typescript-eslint and Workbox/PWA entries in npm's count are propagated findings through these packages, not additional advisory IDs. The original GitHub records for the remaining glob ignore and minimatch escape advisories were also opened directly and confirm their affected/patched versions.

## Remaining blockers — not waived

`npm explain glob minimatch` establishes these actual installed chains:

1. Production: `@fastify/static@10.1.6 → glob@13.0.7 → minimatch@10.2.6`. Static requires glob `^13.0.0`; this glob requires minimatch `^10.2.2`.
2. Development/build: `vite-plugin-pwa@2.0.0 → workbox-build@7.4.1 → glob@11.1.0 → minimatch@10.2.6`. Workbox requires glob `^11.0.1`; this glob requires minimatch `^10.1.1`.
3. ESLint/typescript-eslint now use separate minimatch `11.0.10` nodes. These do not fix the shared major-10 node used above.

Official registry metadata confirms `glob@14.0.6` exists, supports Node `18 || 20 || >=22` and requires minimatch `^11.0.5` and path-scurry `^3.0.0`. `minimatch@11.0.10` exists and supports Node `20 || >=22`. These versions are outside the current parent dependency majors. A transitive override would still force a major compatibility change; it is not an authorized patch fix. No override was added.

The complete audit proposes `vite-plugin-pwa@1.1.0` with `isSemVerMajor: true` (a major downgrade from 2.0.0), not an automatically acceptable upgrade. Production audit's `fixAvailable: true` alone is not evidence that the pinned parent ranges have a safe same-major resolution.

**Status: blocked pending a separately approved parent-package/major resolution and regression plan.** Do not mark dependency security complete, waive production findings because the UI is an SPA, or describe the remaining findings as development-only. This review did not prove an attacker-controlled glob/ignore/escape call path in this application; package-level advisory evidence is sufficient to retain the blocker without inventing exploitability.

## Installation and Node compatibility limits

- Current runtime is Node `22.22.1`. Existing `jsdom@30.1.2`, `@asamuzakjp/css-color@7.1.5`, `@asamuzakjp/dom-selector@9.2.4` and `w3c-xmlserializer@6.0.0` require `^22.22.2 || ^24.15.0 || >=26.0.0`. npm emitted EBADENGINE for all four during this continuation's React install. The broad root `>=22` declaration does not guarantee compatibility with every Node 22 patch.
- React/router meet their inspected peer/engine declarations on this runtime; successful tests do not cancel the four other engine mismatches. Validation on a matching supported Node 22 patch remains required. No host runtime or engine contract was changed here.
- The previous agent's ordinary script-enabled `npm ci` failed during better-sqlite3's `node-gyp rebuild`: `gyp ERR! stack Error: Could not find any Visual Studio installation to use`, requesting the Visual Studio `Desktop development with C++` workload. Its local npm log `2026-12-03T12_39_50_012Z-debug-0.log` was inspected before npm log rotation removed it. This is an installation failure, not a clean-install pass.
- The following previous-agent `npm ci --ignore-scripts` succeeded (log `2026-12-03T12_43_11_201Z-debug-0.log`, also inspected before rotation). Skipping scripts does not validate native installation. The final React-only install also deliberately skipped scripts; ordinary clean ci was not rerun as if this fixed MSVC.
- This continuation verified the existing native binding with a fresh `better-sqlite3(':memory:')`, `SELECT 1 AS ok`, then close. Later all 269 server tests passed against temporary test databases, including restore subprocess tests. This establishes the current installed binding works in those tests, not that a fresh Windows ci can build it. The origin/reproducibility of that already-present binding is not independently established here.
- No real data, production volumes, remote host, Docker runtime, workflow or deployment scripts were accessed/changed for this dependency work. No commit, staging, push, deployment, task archival or child agent.

## Verification on final React 19.3.0 tree

Used the trellis-check methodology directly without spawning a checker. Gates were run strictly sequentially with `GOMAXPROCS=2` and `NODE_OPTIONS=--max-old-space-size=2048` for npm checks:

| Command | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm test -- --maxWorkers=1` (60-second tool budget) | Timed out after exactly 60 seconds without final results; not a pass |
| Same full test command (240-second tool budget) | Exit 1 at reported 79.23 s: `[vitest-pool]: Worker forks emitted error.`; server worker exited unexpectedly with code `3765269347`; summary 16 passed files / 129 passed tests, incomplete; not a pass |
| `npm run build` | Pass: web/PWA artifacts and server build; seed 372 recipes |
| `npm test -- --project=server src/server/modules/consumption/consumption.test.ts --maxWorkers=1` | Pass: 1 file / 29 tests, 12.61 s |
| `npm test -- --project=server --maxWorkers=1` | Pass: all 15 server files / 269 tests, 84.56 s |
| `npm test -- --project=web --maxWorkers=1` | Pass: all 16 web files / 111 tests, 52.08 s |
| `npm ls react react-dom react-router --all` | Pass, no invalid peer tree |
| `npm ls --all --json` | Exit 0 |
| `git diff --check` | Pass, existing CRLF normalization warnings only |

The serial project runs cover all 31 configured test files / 380 tests. They do not erase the failed single-command combined gate or establish its native worker failure's root cause. No test/config change was made to hide that failure. No production HTTPS, device/browser, Docker image or fresh native-install acceptance is claimed.
