-- 001_init.sql
-- 迁移元数据表。应用侧也会以 IF NOT EXISTS 建一次，这里保留为权威定义。
CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
