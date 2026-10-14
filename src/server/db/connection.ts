import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

/**
 * 打开数据库并应用 pragma。整个进程只允许有一个连接句柄，由调用方注入。
 * pragma 只在此处设置（见 `.trellis/spec/backend/database-guidelines.md`）。
 */
export function openDatabase(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL'); // 多个读者、一个写者
  db.pragma('foreign_keys = ON'); // SQLite 默认关闭，必须显式打开
  db.pragma('busy_timeout = 5000'); // 等锁而不是立刻失败
  db.pragma('synchronous = NORMAL'); // 配合 WAL 安全，比 FULL 快得多
  return db;
}

export function databasePath(dataDir: string): string {
  return join(dataDir, 'app.db');
}

/**
 * 只读打开一个数据库文件，用于校验备份。注意**不要**在这里设置 WAL 等
 * 写型 pragma：只读连接上执行它们会失败。
 */
export function openReadOnly(file: string): Db {
  return new Database(file, { readonly: true, fileMustExist: true });
}
