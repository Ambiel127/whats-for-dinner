import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import '@fastify/cookie';
import { UnauthorizedError } from './errors.js';
import {
  SESSION_COOKIE,
  sessionCookieOptions,
} from '../modules/auth/session-cookie.js';
import { resolveAndRenew, type AuthDeps, type SessionView } from '../modules/auth/service.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** 本次请求解析出的有效会话；未登录时为 null。 */
    auth: SessionView | null;
  }
}

/** 无需登录即可访问的 `/api/*` 路径。其余 `/api/*` 一律要求会话。 */
const PUBLIC_API_PATHS = new Set([
  '/api/health',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/session',
]);

export function isPublicApiPath(path: string): boolean {
  return PUBLIC_API_PATHS.has(path);
}

/**
 * 自己负责写会话 cookie 的路径。这些路由会显式 `Set-Cookie`，
 * 插件不得再补一个同名 cookie，否则两个 `Set-Cookie` 谁生效取决于浏览器。
 */
const COOKIE_MANAGING_PATHS = new Set(['/api/auth/login', '/api/auth/logout']);

function normalizePath(url: string): string {
  const withoutQuery = url.split('?')[0] ?? '';
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

/** Cookie 配置：续期时重新下发 cookie 需要这两个值。 */
export type AuthPluginOptions = {
  secureCookie: boolean;
  ttlSeconds: number;
};

/**
 * 会话守卫。挂在 `/api/*` 上：
 * - 解析 cookie 并滑动续期；续期只发生在这一个请求内，不引入任何轮询。
 * - 公共路径放行，但仍填充 `request.auth`，供 `/api/auth/session` 使用。
 * - 其余路径无有效会话即 401，交给统一错误信封。
 */
export function createAuthPlugin(deps: AuthDeps, options: AuthPluginOptions) {
  const { secureCookie, ttlSeconds } = options;
  return function authPlugin(app: FastifyInstance): void {
    app.addHook('onRequest', (req: FastifyRequest, reply: FastifyReply, done) => {
      const path = normalizePath(req.url);
      if (!path.startsWith('/api/')) {
        req.auth = null;
        done();
        return;
      }

      const token = req.cookies[SESSION_COOKIE];
      let session: SessionView | null;
      try {
        session = resolveAndRenew(deps, token);
      } catch (err) {
        // 解析会话失败按未登录处理，但完整记录以便排查。
        req.log.error({ err, requestId: req.id }, 'session resolution failed');
        session = null;
      }
      req.auth = session;

      // 滑动续期必须同时滑动浏览器侧 cookie 的 `Max-Age`。否则数据库里的
      // 会话虽然续了期，浏览器仍会在首次下发后的第 7 天无条件删除 cookie，
      // 让「持续使用即续期」失效。续期仍只发生在这一次真实请求内，
      // 不引入任何定时器或轮询。
      if (session && token && !COOKIE_MANAGING_PATHS.has(path)) {
        reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(secureCookie, ttlSeconds));
      }

      if (isPublicApiPath(path) || session) {
        done();
        return;
      }
      done(new UnauthorizedError());
    });
  };
}
