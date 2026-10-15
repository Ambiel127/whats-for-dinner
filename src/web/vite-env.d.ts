/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `mock`（默认）或 `live`。只有 `src/web/lib/index.ts` 可以读取它。 */
  readonly VITE_API_MODE?: 'mock' | 'live';
  /** mock 模式的登录账号，与 `.env` 的 APP_USERNAME/APP_PASSWORD 保持一致。 */
  readonly VITE_MOCK_USERNAME?: string;
  readonly VITE_MOCK_PASSWORD?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
