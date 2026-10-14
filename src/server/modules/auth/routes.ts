import type { FastifyInstance } from 'fastify';
import { LoginInputSchema, SessionResponseSchema } from '../../../shared/schemas.js';
import { ValidationError } from '../../http/errors.js';
import * as authService from './service.js';
import type { AuthDeps } from './service.js';
import {
  clearedCookieOptions,
  SESSION_COOKIE,
  sessionCookieOptions,
} from './session-cookie.js';

export type AuthRouteOptions = {
  deps: AuthDeps;
  secureCookie: boolean;
  ttlSeconds: number;
};

export function registerAuthRoutes(app: FastifyInstance, opts: AuthRouteOptions): void {
  const { deps, secureCookie, ttlSeconds } = opts;

  app.post('/api/auth/login', (req, reply) => {
    const parsed = LoginInputSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError('请输入用户名和密码', {
        field: parsed.error.issues[0]?.path.join('.') || undefined,
      });
    }

    const { token, session } = authService.login(deps, parsed.data);
    req.log.info({ route: '/api/auth/login' }, 'login succeeded');

    reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(secureCookie, ttlSeconds));
    return SessionResponseSchema.parse({
      status: 'authenticated' as const,
      username: session.username,
      expiresAt: session.expiresAt,
    });
  });

  app.post('/api/auth/logout', (req, reply) => {
    authService.logout(deps, req.cookies[SESSION_COOKIE]);
    req.log.info({ route: '/api/auth/logout' }, 'logout');
    reply.setCookie(SESSION_COOKIE, '', clearedCookieOptions(secureCookie));
    return SessionResponseSchema.parse({
      status: 'anonymous' as const,
      username: null,
      expiresAt: null,
    });
  });

  app.get('/api/auth/session', (req) => {
    if (!req.auth) {
      return SessionResponseSchema.parse({
        status: 'anonymous' as const,
        username: null,
        expiresAt: null,
      });
    }
    return SessionResponseSchema.parse({
      status: 'authenticated' as const,
      username: req.auth.username,
      expiresAt: req.auth.expiresAt,
    });
  });
}
