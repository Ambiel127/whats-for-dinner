-- 004_sessions.sql
-- 单账号会话。不存明文会话标识：id 是 cookie 中随机令牌的 SHA-256 摘要，
-- 因此数据库或备份泄露不能直接换取登录态。
-- 无固定最长有效期：expires_at 只在用户主动活动时滑动续期；
-- 后台轮询等非用户主动行为不续期。

CREATE TABLE sessions
  -- 单账号会话。id 是 cookie 中随机令牌的 SHA-256 摘要，不存明文；
  -- 无固定最长有效期，expires_at 只在用户主动活动时滑动续期。
(
  -- sha256(token) 十六进制摘要，非明文令牌
  id           TEXT PRIMARY KEY,
  username     TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  -- 最近一次用户主动活动时刻，用于滑动续期
  last_seen_at TEXT NOT NULL,
  -- 空闲过期时刻 = last_seen_at + SESSION_TTL_DAYS
  expires_at   TEXT NOT NULL,
  -- 主动登出时刻；非空即视为已失效
  revoked_at   TEXT
);

CREATE INDEX idx_sessions_expires ON sessions(expires_at);
