/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `mock`（默认）或 `live`。只有 `src/web/lib/index.ts` 可以读取它。 */
  readonly VITE_API_MODE?: 'mock' | 'live';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
