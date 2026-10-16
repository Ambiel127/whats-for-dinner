import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './connection.js';

/**
 * 版本化迁移：只做前向迁移，已应用的迁移文件不可修改
 * （见 `.trellis/spec/backend/database-guidelines.md`）。
 *
 * 迁移文件以 `NNN_description.sql` 命名，按编号顺序应用；
 * 每个文件在自己的事务中执行。
 */

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

const FILE_PATTERN = /^(\d+)_(.+)\.sql$/;

type Migration = { version: number; name: string; sql: string };

export function listMigrations(dir: string = MIGRATIONS_DIR): Migration[] {
  const files = readdirSync(dir).filter((f) => FILE_PATTERN.test(f));
  const migrations = files.map((file) => {
    const match = FILE_PATTERN.exec(file);
    // 正则已保证匹配
    if (!match) throw new Error(`迁移文件名无法解析：${file}`);
    const [, versionText, name] = match;
    if (versionText === undefined || name === undefined) {
      throw new Error(`迁移文件名无法解析：${file}`);
    }
    return {
      version: Number.parseInt(versionText, 10),
      name,
      sql: readFileSync(join(dir, file), 'utf8'),
    };
  });
  migrations.sort((a, b) => a.version - b.version);

  const seen = new Set<number>();
  for (const m of migrations) {
    if (seen.has(m.version)) throw new Error(`迁移版本号重复：${m.version}`);
    seen.add(m.version);
  }
  return migrations;
}

/** 已应用的最高迁移版本号；未初始化时为 0。 */
export function getMigrationVersion(db: Db): number {
  const row = db
    .prepare(
      `SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations`,
    )
    .get() as { version: number } | undefined;
  return row?.version ?? 0;
}

/**
 * 应用所有未执行的迁移。返回本次应用的版本号列表。
 */
export function migrate(db: Db, dir: string = MIGRATIONS_DIR): number[] {
  // 引导建表：必须先有这张表才能查询已应用的版本，所以不能只依赖
  // 001_init.sql。二者定义必须逐字一致——表已存在时 001 的
  // IF NOT EXISTS 是空操作，不会补上这里缺失的注释。
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations
      -- 迁移元数据：记录已应用的迁移版本，由 migrate.ts 在启动时读取。
      -- 与 001_init.sql 的权威定义保持一致（见 database-guidelines.md → Schema Comments）。
    (
      -- 迁移文件的数字前缀，如 002
      version    INTEGER PRIMARY KEY,
      -- 迁移文件名，便于人工核对
      name       TEXT NOT NULL,
      -- 应用时刻，ISO 8601 UTC
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as {
      version: number;
    }[]).map((r) => r.version),
  );

  const pending = listMigrations(dir).filter((m) => !applied.has(m.version));
  const record = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
  );

  for (const migration of pending) {
    const run = db.transaction(() => {
      db.exec(migration.sql);
      record.run(migration.version, migration.name, new Date().toISOString());
    });
    run();
  }

  return pending.map((m) => m.version);
}
