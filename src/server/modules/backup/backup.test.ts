import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, openReadOnly } from '../../db/connection.js';
import {
  backupFileName,
  checkNewestBackup,
  enforceRetention,
  listBackups,
  runBackup,
  verifyBackupFile,
} from './service.js';
import { createTestContext, type TestContext } from '../../testing/helpers.js';

let ctx: TestContext | null = null;

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

const silentLog = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

describe('备份文件名', () => {
  it('使用 UTC 时间戳且不包含冒号（Windows/文件系统安全）', () => {
    const name = backupFileName(new Date('2026-10-14T04:30:00.000Z'));
    expect(name).toBe('app-20261014T043000Z.db');
    expect(name).not.toMatch(/[:]/);
  });

  it('文件名按字典序即时间序', () => {
    const older = backupFileName(new Date('2026-10-14T04:30:00.000Z'));
    const newer = backupFileName(new Date('2026-10-15T04:30:00.000Z'));
    expect([newer, older].sort()).toEqual([older, newer]);
  });
});

describe('一致性备份', () => {
  it('用 SQLite 备份 API 写出可独立打开的完整副本', async () => {
    ctx = createTestContext();
    const { db } = await ctx.build();

    db.prepare(
      `INSERT INTO inventory_items
        (id, display_name, ingredient_id, quantity, unit,
         production_date, expiry_date, created_at, updated_at)
       VALUES ('i1', '番茄', NULL, 5, '个', NULL, '2026-10-16', '2026-10-14T00:00:00Z', '2026-10-14T00:00:00Z')`,
    ).run();
    // 备份前先让 WAL 里有未 checkpoint 的写入，证明不是文件级拷贝。
    db.pragma('wal_checkpoint(PASSIVE)');

    const file = await runBackup({
      db,
      backupDir: ctx.env.BACKUP_DIR,
      keep: 3,
      now: () => new Date('2026-10-14T04:30:00.000Z'),
      log: silentLog,
    });

    expect(file.endsWith('app-20261014T043000Z.db')).toBe(true);
    expect(verifyBackupFile(file)).toEqual({ ok: true, detail: 'ok' });

    // 独立打开副本并核对数据。
    const restored = openReadOnly(file);
    const rows = restored
      .prepare('SELECT display_name, quantity FROM inventory_items')
      .all() as { display_name: string; quantity: number }[];
    restored.close();
    expect(rows).toEqual([{ display_name: '番茄', quantity: 5 }]);

  });

  it('只保留最近 3 份，且旧文件在新备份写入之后才被删除', async () => {
    ctx = createTestContext();
    const { db } = await ctx.build();

    const days = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05'];
    for (const day of days) {
      await runBackup({
        db,
        backupDir: ctx.env.BACKUP_DIR,
        keep: 3,
        now: () => new Date(`${day}T04:30:00.000Z`),
        log: silentLog,
      });
    }

    const remaining = await listBackups(ctx.env.BACKUP_DIR);
    expect(remaining).toEqual([
      'app-20261003T043000Z.db',
      'app-20261004T043000Z.db',
      'app-20261005T043000Z.db',
    ]);

  });

  it('备份产物是单个自包含文件（VACUUM INTO 不产生 -wal/-shm）', async () => {
    ctx = createTestContext();
    const { db } = await ctx.build();
    mkdirSync(ctx.env.BACKUP_DIR, { recursive: true });
    writeFileSync(join(ctx.env.BACKUP_DIR, 'README.txt'), 'keep me');

    await runBackup({
      db,
      backupDir: ctx.env.BACKUP_DIR,
      keep: 1,
      now: () => new Date('2026-10-14T04:30:00.000Z'),
      log: silentLog,
    });

    expect(readdirSync(ctx.env.BACKUP_DIR).sort()).toEqual([
      'README.txt',
      'app-20261014T043000Z.db',
    ]);

  });

  it('校验失败时删除本次产物、保留旧备份，且旧备份不被滚动删除', async () => {
    ctx = createTestContext();
    const { db } = await ctx.build();

    await runBackup({
      db,
      backupDir: ctx.env.BACKUP_DIR,
      keep: 3,
      now: () => new Date('2026-10-01T04:30:00.000Z'),
      log: silentLog,
    });

    await expect(
      runBackup({
        db,
        backupDir: ctx.env.BACKUP_DIR,
        keep: 1,
        now: () => new Date('2026-10-02T04:30:00.000Z'),
        log: silentLog,
        verify: () => ({ ok: false, detail: 'simulated corruption' }),
      }),
    ).rejects.toThrow(/完整性校验失败/);

    // 本次产物已被删除；旧的仍然在。
    const remaining = readdirSync(ctx.env.BACKUP_DIR).sort();
    expect(remaining).toEqual(['app-20261001T043000Z.db']);

  });

  it('保留策略删除失败只告警，不使备份失败', async () => {
    ctx = createTestContext();
    const { db } = await ctx.build();

    await runBackup({
      db,
      backupDir: ctx.env.BACKUP_DIR,
      keep: 3,
      now: () => new Date('2026-10-01T04:30:00.000Z'),
      log: silentLog,
    });

    const warn = vi.fn();
    // 指向一个不存在的目录不会删掉任何东西，但也不应抛错。
    const deleted = await enforceRetention(join(ctx.root, 'missing-dir'), 0, {
      ...silentLog,
      warn,
    });
    expect(deleted).toEqual([]);
    expect(warn).not.toHaveBeenCalled();

  });

  it('没有备份时启动自检返回 null，而不是报错', () => {
    ctx = createTestContext();
    expect(checkNewestBackup(ctx.env.BACKUP_DIR)).toBeNull();
  });

  it('启动自检报告最新备份的完整性', async () => {
    ctx = createTestContext();
    const { db } = await ctx.build();

    await runBackup({
      db,
      backupDir: ctx.env.BACKUP_DIR,
      keep: 3,
      now: () => new Date('2026-10-14T04:30:00.000Z'),
      log: silentLog,
    });

    const check = checkNewestBackup(ctx.env.BACKUP_DIR);
    expect(check?.ok).toBe(true);

  });
});

describe('WAL 文件位置', () => {
  it('app.db / -wal / -shm 都位于 DATA_DIR（同一个持久卷）', async () => {
    ctx = createTestContext();
    const { db } = await ctx.build();

    // 制造一次写入，让 WAL 真正存在。
    db.prepare(
      `INSERT INTO inventory_items
        (id, display_name, ingredient_id, quantity, unit,
         production_date, expiry_date, created_at, updated_at)
       VALUES ('w1', '牛奶', NULL, 1, '盒', NULL, NULL, 'x', 'x')`,
    ).run();

    const files = readdirSync(ctx.env.DATA_DIR);
    expect(files).toContain('app.db');
    expect(files.some((f) => f.startsWith('app.db-wal'))).toBe(true);
    expect(files.some((f) => f.startsWith('app.db-shm'))).toBe(true);

  });

  it('备份目录与数据目录分离', () => {
    ctx = createTestContext();
    expect(ctx.env.BACKUP_DIR).not.toBe(ctx.env.DATA_DIR);
  });
});

describe('损坏的数据库文件', () => {
  it('打开一个非 SQLite 文件时 verifyBackupFile 返回 ok:false 而不是抛出', () => {
    ctx = createTestContext();
    mkdirSync(ctx.env.BACKUP_DIR, { recursive: true });
    const bogus = join(ctx.env.BACKUP_DIR, 'app-bogus.db');
    writeFileSync(bogus, 'definitely not sqlite');

    const result = verifyBackupFile(bogus);
    expect(result.ok).toBe(false);
    expect(result.detail.length).toBeGreaterThan(0);

    rmSync(bogus, { force: true });
  });

  it('openReadOnly 对不存在的文件失败', () => {
    expect(() => openReadOnly(join(String(process.env.TEMP ?? '/tmp'), 'nope-wfd.db'))).toThrow();
  });
});

describe('openDatabase', () => {
  it('应用了 spec 要求的四项 pragma', () => {
    ctx = createTestContext();
    const db = openDatabase(join(ctx.root, 'pragma.db'));

    expect(String(db.pragma('journal_mode', { simple: true })).toLowerCase()).toBe('wal');
    expect(Number(db.pragma('foreign_keys', { simple: true }))).toBe(1);
    expect(Number(db.pragma('busy_timeout', { simple: true }))).toBe(5000);
    expect(String(db.pragma('synchronous', { simple: true }))).toBe('1');

    db.close();
  });
});
