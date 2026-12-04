import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Db } from '../../db/connection.js';
import type { Env } from '../../env.js';
import { RateLimitedError, UnauthorizedError, ValidationError } from '../../http/errors.js';
import * as repo from './repository.js';

/**
 * 单账号会话服务。规则（`design.md` §4.4）：
 * - 凭据来自环境变量，没有注册、没有用户表。
 * - 会话标识是随机 token；数据库里只存其 SHA-256 摘要。
 * - 7 天滑动空闲过期，没有固定最长有效期。
 * - 只有「已认证的请求」会续期；续期由请求驱动，因此后台轮询必须不存在
 *   （前端规则：任何 query 都不得设置 `refetchInterval`）。
 */

export type AuthDeps = {
  db: Db;
  env: Pick<Env, 'APP_USERNAME' | 'APP_PASSWORD' | 'SESSION_TTL_DAYS'>;
  now: () => Date;
  newId: () => string;
};

export type SessionView = {
  id: string;
  username: string;
  expiresAt: string;
  lastSeenAt: string;
};

function ttlMs(deps: AuthDeps): number {
  return deps.env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
}

/** 摘要后的定长比较：长度与内容都不影响耗时。 */
function constantTimeEqual(a: string, b: string): boolean {
  const digestA = createHash('sha256').update(a, 'utf8').digest();
  const digestB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(digestA, digestB);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function toView(session: repo.SessionRecord): SessionView {
  return {
    id: session.id,
    username: session.username,
    expiresAt: session.expiresAt,
    lastSeenAt: session.lastSeenAt,
  };
}

export function verifyCredentials(deps: AuthDeps, username: string, password: string): boolean {
  // 两个比较都执行，避免短路暴露哪一个不匹配。
  const userOk = constantTimeEqual(username, deps.env.APP_USERNAME);
  const passOk = constantTimeEqual(password, deps.env.APP_PASSWORD);
  return userOk && passOk;
}

const failedLogins = new WeakMap<Db, number[]>();
const LOGIN_WINDOW_MS = 600000;
const LOGIN_FAILURE_LIMIT = 10;

export function login(
  deps: AuthDeps,
  input: { username: string; password: string },
): { token: string; session: SessionView } {
  // 同步检查和记账，HTTP 并发不能在二者之间插入。
  const timestamp = deps.now().getTime();
  const failures = (failedLogins.get(deps.db) ?? []).filter(
    (time) => time + LOGIN_WINDOW_MS > timestamp,
  );
  failedLogins.set(deps.db, failures);
  const oldest = failures[0];
  if (failures.length >= LOGIN_FAILURE_LIMIT && oldest !== undefined) {
    throw new RateLimitedError(
      '登录尝试过多，请稍后重试',
      Math.max(1, Math.ceil((oldest + LOGIN_WINDOW_MS - timestamp) / 1000)),
    );
  }
  if (!verifyCredentials(deps, input.username, input.password)) {
    failures.push(timestamp);
    // 不区分「用户名错」和「密码错」，也不回显提交的内容。
    throw new UnauthorizedError('用户名或密码不正确');
  }

  failedLogins.delete(deps.db);
  const token = randomBytes(32).toString('base64url');
  const now = deps.now();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlMs(deps)).toISOString();

  repo.pruneSessions(deps.db, nowIso);
  repo.insertSession(deps.db, {
    id: hashToken(token),
    username: deps.env.APP_USERNAME,
    createdAt: nowIso,
    expiresAt,
  });

  const created = repo.findSessionById(deps.db, hashToken(token));
  if (!created) throw new ValidationError('会话创建失败，请重试');

  return { token, session: toView(created) };
}

/**
 * 解析并滑动续期。返回 null 表示无有效会话。
 * 续期写发生在这一次请求内，因此「用户主动操作」与「续期」是同一次调用。
 */
export function resolveAndRenew(deps: AuthDeps, token: string | undefined): SessionView | null {
  if (!token) return null;

  const id = hashToken(token);
  const session = repo.findSessionById(deps.db, id);
  if (!session) return null;

  const nowIso = deps.now().toISOString();
  if (session.revokedAt !== null) return null;
  if (session.expiresAt <= nowIso) return null;

  const expiresAt = new Date(deps.now().getTime() + ttlMs(deps)).toISOString();
  repo.touchSession(deps.db, id, nowIso, expiresAt);

  return { ...toView(session), lastSeenAt: nowIso, expiresAt };
}

export function logout(deps: AuthDeps, token: string | undefined): void {
  if (!token) return;
  repo.revokeSession(deps.db, hashToken(token), deps.now().toISOString());
}
