-- 001_init.sql
-- 迁移元数据表。migrate.ts 在应用迁移前会以 IF NOT EXISTS 引导建一次
-- （它必须先有这张表才能查询已应用版本），因此本文件在真实运行中是空操作。
-- 保留它是为了让「所有 schema 都在迁移文件里」这一约定成立，也是
-- scripts/sync-schema-comments.mjs 的读取来源。两边定义必须逐字一致。

CREATE TABLE IF NOT EXISTS schema_migrations
  -- 迁移元数据：记录已应用的迁移版本，由 migrate.ts 在启动时读取。
(
  -- 迁移文件的数字前缀，如 002
  version    INTEGER PRIMARY KEY,
  -- 迁移文件名，便于人工核对
  name       TEXT NOT NULL,
  -- 应用时刻，ISO 8601 UTC
  applied_at TEXT NOT NULL
);
