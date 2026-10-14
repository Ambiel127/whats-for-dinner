import { httpApi } from './http.js';
import { createMockApi } from './mock.js';
import { setUnauthorizedListener, type ApiClient } from './client.js';

/**
 * 唯一允许读取 `VITE_API_MODE` 的地方。
 * 其他任何文件都不能分支 mock/live——那种分支最终会把 mock 路径带上线。
 */

// vite 的 import.meta.env 在 Node 测试环境（vitest jsdom）下也存在；
// 为降低环境差异，用可选链兜底。
const mode = import.meta.env?.VITE_API_MODE ?? 'mock';

export const api: ApiClient = mode === 'live' ? httpApi : createMockApi();

export { setUnauthorizedListener };
export type { ApiClient } from './client.js';
export { ApiRequestError, errorMessage } from './client.js';
