/**
 * 会话 Cookie 的唯一声明点。会话标识是 bearer token，绝不能进日志。
 */

export const SESSION_COOKIE = 'wfd_session';

export type CookieOptions = {
  path: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax' | 'strict' | 'none';
  maxAge: number;
};

/**
 * `secure` 只在 HTTPS 部署下打开；生产环境经 Caddy 终结 TLS，
 * 浏览器侧仍是 HTTPS，因此必须为 true。
 * `maxAge` 与会话 TTL 同步滑动，不设固定最长有效期。
 */
export function sessionCookieOptions(
  secure: boolean,
  ttlSeconds: number,
): CookieOptions {
  return {
    path: '/',
    httpOnly: true,
    secure,
    sameSite: 'lax',
    maxAge: ttlSeconds,
  };
}

export function clearedCookieOptions(secure: boolean): CookieOptions {
  return { ...sessionCookieOptions(secure, 0), maxAge: 0 };
}
