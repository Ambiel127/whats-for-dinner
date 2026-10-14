#!/usr/bin/env node
/**
 * 恢复演练 / 实际恢复工具。
 *
 * 用法：
 *   node scripts/restore.mjs --list
 *   node scripts/restore.mjs --check <backup-file>
 *   node scripts/restore.mjs --to <target-dir> [--from <backup-file>]
 *
 * 默认行为（不给 --to）是**演练**：把最新备份恢复到一个临时目录并校验完整性，
 * 不触碰正在运行的 /data 卷。这是设计意图——恢复流程必须能在不影响生产
 * 数据的前提下反复验证。
 *
 * 真正覆盖生产数据只在明确给出 `--to /data` 且带 `--force` 时执行，
 * 并会先把现有 app.db 改名为 `app.db.pre-restore-<stamp>` 保留。
 */
import { existsSync, copyFileSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function parseArgs(argv) {
  const args = { list: false, check: null, from: null, to: null, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--list') args.list = true;
    else if (arg === '--check') args.check = argv[++i];
    else if (arg === '--from') args.from = argv[++i];
    else if (arg === '--to') args.to = argv[++i];
    else if (arg === '--force') args.force = true;
  }
  return args;
}

function backupDir() {
  return process.env.BACKUP_DIR ?? join(root, 'backups');
}

function listBackups(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^app-.*\.db$/.test(name))
    .sort();
}

function integrity(path) {
  let db = null;
  try {
    db = new Database(path, { readonly: true, fileMustExist: true });
    const row = db.prepare('PRAGMA integrity_check').get();
    return { ok: row?.integrity_check === 'ok', detail: row?.integrity_check ?? 'unknown' };
  } catch (err) {
    return { ok: false, detail: err.message };
  } finally {
    db?.close();
  }
}

/**
 * 记录清单：恢复演练不只校验「文件能打开」，还要证明关键数据在。
 * 用 `sqlite_master` 判断表是否存在，避免对空库也报成功。
 */
function inventory(path) {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row.name);
    const counts = {};
    for (const table of ['inventory_items', 'ingredients', 'consumption_events', 'schema_migrations']) {
      if (!tables.includes(table)) continue;
      counts[table] = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    }
    const version = tables.includes('schema_migrations')
      ? db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations').get().v
      : 0;
    return { tables, counts, version };
  } finally {
    db.close();
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = backupDir();
  const backups = listBackups(dir);

  if (args.list) {
    console.log(`备份目录: ${dir}`);
    if (backups.length === 0) console.log('  (没有备份)');
    for (const name of backups) {
      const path = join(dir, name);
      const bytes = statSync(path).size;
      const check = integrity(path);
      console.log(`  ${name}  ${String(bytes).padStart(9)} bytes  ${check.ok ? 'OK' : `损坏: ${check.detail}`}`);
    }
    return;
  }

  if (args.check) {
    const path = resolve(args.check);
    const check = integrity(path);
    console.log(`${path}: ${check.ok ? 'OK' : `损坏 — ${check.detail}`}`);
    if (check.ok) console.log(JSON.stringify(inventory(path), null, 2));
    process.exitCode = check.ok ? 0 : 1;
    return;
  }

  const from = args.from ? resolve(args.from) : backups.length ? join(dir, backups.at(-1)) : null;
  if (!from) {
    console.error(`没有可用的备份（目录：${dir}）。先用 --list 检查，或用 --from 指定文件。`);
    process.exitCode = 1;
    return;
  }
  if (!existsSync(from)) {
    console.error(`找不到备份文件: ${from}`);
    process.exitCode = 1;
    return;
  }

  const check = integrity(from);
  if (!check.ok) {
    console.error(`备份完整性校验失败: ${check.detail}`);
    process.exitCode = 1;
    return;
  }

  const target = args.to ? resolve(args.to) : join(tmpdir(), `wfd-restore-drill-${Date.now()}`);
  const isProdData = target === resolve(process.env.DATA_DIR ?? join(root, 'data'));

  if (isProdData && !args.force) {
    console.error('目标目录是当前 DATA_DIR。确认要覆盖请加 --force（原文件会被改名保留）。');
    process.exitCode = 1;
    return;
  }

  mkdirSync(target, { recursive: true });
  const dest = join(target, 'app.db');

  if (isProdData && existsSync(dest)) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const keep = `${dest}.pre-restore-${stamp}`;
    renameSync(dest, keep);
    console.log(`已保留原数据库为: ${keep}`);
    // WAL 侧文件不能跟着旧库留下，否则恢复后的库会与陈旧的 WAL 不一致。
    for (const suffix of ['-wal', '-shm']) {
      rmSync(`${dest}${suffix}`, { force: true });
    }
  }

  copyFileSync(from, dest);
  const after = integrity(dest);
  console.log(`恢复: ${from} -> ${dest}`);
  console.log(`完整性: ${after.ok ? 'OK' : `失败 — ${after.detail}`}`);
  console.log(JSON.stringify(inventory(dest), null, 2));

  if (!isProdData) {
    console.log('\n这是一次恢复演练（未触碰生产数据卷）。');
  }
  process.exitCode = after.ok ? 0 : 1;
}

main();
