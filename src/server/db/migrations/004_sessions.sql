-- 004_sessions.sql
-- 单账号会话。不存明文会话标识：`id` 是 cookie 中随机令牌的 SHA-256 摘要，
-- 因此数据库或备份泄露不能直接换取登录态。
-- 无固定最长有效期：expires_at 只在用户主动活动时滑动续期。

CREATE TABLE sessions (
  id           TEXT PRIMARY KEY,        -- sha256(token) 十六进制
  username     TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  revoked_at   TEXT
);

CREATE INDEX idx_sessions_expires ON sessions(expires_at);
