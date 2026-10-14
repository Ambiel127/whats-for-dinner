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
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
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
