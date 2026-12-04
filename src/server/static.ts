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

  app.addHook('onSend', async (request, reply, payload) => {
    const path = request.url.split('?')[0] ?? '/';
    if (distDir === null || path === '/api' || path.startsWith('/api/')) return payload;

    const contentType = String(reply.getHeader('content-type') ?? '');
    const hashedAsset = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(path);
    const isSuccessfulFile = reply.statusCode === 200 || reply.statusCode === 304;

    if (hashedAsset && isSuccessfulFile && !contentType.startsWith('text/html')) {
      reply.header('cache-control', 'public, max-age=31536000, immutable');
    } else {
      reply.header('cache-control', 'no-cache');
    }
    return payload;
  });

  if (distDir !== null) {
    await app.register(fastifyStatic, {
      root: distDir,
      prefix: '/',
      wildcard: false,
      // 缓存头由下方 onSend 按真实响应文件名逐个判定。
      maxAge: 0,
      immutable: false,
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
    if (distDir === null || req.method !== 'GET' || path === '/api' || path.startsWith('/api/')) {
      return reply.status(404).send({
        error: { code: 'not_found', message: '找不到这条记录' },
      });
    }
    return reply.type('text/html').sendFile('index.html', { maxAge: 0, immutable: false });
  });
}
