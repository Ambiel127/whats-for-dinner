import { httpApi } from './http';
import { createMockApi } from './mock';
import {
  guardApiBySessionGeneration,
  setUnauthorizedListener,
  type ApiClient,
} from './client';

/**
 * 唯一允许读取 `VITE_API_MODE` 的地方。
 * 其他任何文件都不能分支 mock/live——那种分支最终会把 mock 路径带上线。
 */

// vite 的 import.meta.env 在 Node 测试环境（vitest jsdom）下也存在；
// 为降低环境差异，用可选链兜底。
const mode = import.meta.env?.VITE_API_MODE ?? 'mock';

const selectedApi: ApiClient = mode === 'live' ? httpApi : createMockApi();
export const api = guardApiBySessionGeneration(selectedApi);

export { setUnauthorizedListener };
export type { ApiClient } from './client';
export {
  ApiRequestError,
  errorMessage,
  type StaleSessionRequestError,
} from './client';
