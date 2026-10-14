import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/**
 * 托管前端构建产物，并提供 SPA 回退。
 *
 * 关键约束：
 * - 只对非 `/api/` 的 GET 回退到 `index.html`；否则一个拼错的 API 路径会
 *   返回 HTML，前端解析响应时得到难以定位的错误。
 * - 目录不存在时静默跳过（开发环境下前端由 Vite 提供）。
 */
export async function registerStatic(
  app: FastifyInstance,
  webDistDir: string | null,
): Promise<void> {
  const distDir = webDistDir !== null && existsSync(webDistDir) ? webDistDir : null;

  if (distDir !== null) {
    await app.register(fastifyStatic, {
      root: distDir,
      prefix: '/',
      wildcard: false,
      // 前端产物文件名带内容哈希，可以长期缓存；index.html 交给下面的回退逻辑。
      maxAge: '1y',
      immutable: true,
      index: false,
    });
    app.log.info({ webDistDir: distDir }, 'static hosting enabled');
  } else {
    app.log.info({ webDistDir }, 'static hosting disabled');
  }

  // 未匹配路由的统一处理。无论是否托管静态资源都要注册：否则开发环境下
  // 一个拼错的 `/api/*` 会落到 Fastify 默认 404 形状，而不是错误信封。
  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0] ?? '/';
    if (distDir === null || req.method !== 'GET' || path.startsWith('/api/')) {
      return reply.status(404).send({
        error: { code: 'not_found', message: '找不到这条记录' },
      });
    }
    return reply.type('text/html').sendFile('index.html', { maxAge: 0, immutable: false });
  });
}
