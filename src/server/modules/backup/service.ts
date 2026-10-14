import { readdirSync } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { openReadOnly, type Db } from '../../db/connection.js';

/**
 * SQLite 一致性备份。
 * - 用 SQLite 自己的生成方式（`VACUUM INTO`），绝不复制正在使用的 WAL 数据库文件。
 *   `VACUUM INTO` 产出一个已合并、无 `-wal`/`-shm` 旁边的单文件副本，
 *   因此备份目录里不会出现侧边文件，也不需要额外的 checkpoint 步骤。
 * - 写入独立的 `/backups` 卷，避免数据卷损坏连带备份一起丢。
 * - 先写新备份并校验通过，再删除超出的旧备份。
 * - 备份在被恢复演练验证前不算「可用」：启动时对最新备份跑 `PRAGMA integrity_check`。
 */

export type BackupLog = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
};

export type BackupDeps = {
  db: Db;
  backupDir: string;
  keep: number;
  now: () => Date;
  log: BackupLog;
  /** 校验函数可注入，便于测试覆盖「校验失败」分支。 */
  verify?: (file: string) => { ok: boolean; detail: string };
};

const BACKUP_PREFIX = 'app-';
const BACKUP_SUFFIX = '.db';

/** `app-20261014T043000Z.db` — 时间戳使用 UTC，避免时区歧义。 */
export function backupFileName(date: Date): string {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return `${BACKUP_PREFIX}${stamp}${BACKUP_SUFFIX}`;
}

function isBackupFile(name: string): boolean {
  return name.startsWith(BACKUP_PREFIX) && name.endsWith(BACKUP_SUFFIX);
}

/** 按文件名升序返回（时间戳定长，字典序即时间序）。 */
export async function listBackups(backupDir: string): Promise<string[]> {
  try {
    return (await readdir(backupDir)).filter(isBackupFile).sort();
  } catch {
    return [];
  }
}

function listBackupsSync(backupDir: string): string[] {
  try {
    return readdirSync(backupDir).filter(isBackupFile).sort();
  } catch {
    return [];
  }
}

/** 在只读连接上校验完整性；任何异常都视为「备份不可用」。 */
export function verifyBackupFile(file: string): { ok: boolean; detail: string } {
  let db: Db | null = null;
  try {
    db = openReadOnly(file);
    const row = db.prepare('PRAGMA integrity_check').get() as
      | { integrity_check: string }
      | undefined;
    const detail = row?.integrity_check ?? 'unknown';
    return { ok: detail === 'ok', detail };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  } finally {
    db?.close();
  }
}

export async function runBackup(deps: BackupDeps): Promise<string> {
  const { db, backupDir, keep, now, log } = deps;
  const verify = deps.verify ?? verifyBackupFile;
  await mkdir(backupDir, { recursive: true });

  const name = backupFileName(now());
  const file = join(backupDir, name);
  const startedAt = Date.now();

  try {
    // `db.backup()`（在线备份 API）与 `VACUUM INTO` 都是 SQLite 自己的
    // 一致性生成方式；这里选后者，因为产物是单个自包含文件。
    // VACUUM INTO 在目标已存在时会失败，因此先用时间戳保证不重名。
    db.prepare('VACUUM INTO ?').run(file);
  } catch (err) {
    log.error({ err, backupFile: name }, 'backup write failed');
    throw err;
  }

  const verified = verify(file);
  if (!verified.ok) {
    // 校验失败就删掉这份坏备份，且**不**继续删除旧备份。
    await rm(file, { force: true });
    log.error({ backupFile: name, detail: verified.detail }, 'backup verify failed');
    throw new Error(`备份完整性校验失败：${verified.detail}`);
  }

  const { size } = await stat(file);
  log.info(
    { backupFile: name, bytes: size, durationMs: Date.now() - startedAt },
    'backup written',
  );

  await enforceRetention(backupDir, keep, log);
  return file;
}

/** 只保留最近 `keep` 份；删除失败只告警，不使已成功的备份失败。 */
export async function enforceRetention(
  backupDir: string,
  keep: number,
  log: BackupLog,
): Promise<string[]> {
  const backups = await listBackups(backupDir);
  const excess = backups.slice(0, Math.max(0, backups.length - keep));
  const deleted: string[] = [];
  for (const name of excess) {
    try {
      await rm(join(backupDir, name), { force: true });
      deleted.push(name);
    } catch (err) {
      log.warn({ err, backupFile: name }, 'backup retention delete failed');
    }
  }
  return deleted;
}

/**
 * 启动自检：校验最新的备份。没有任何备份时返回 `null`
 * （首次启动尚无备份属于正常状态，不是错误）。
 */
export function checkNewestBackup(backupDir: string): {
  file: string;
  ok: boolean;
  detail: string;
} | null {
  const newest = listBackupsSync(backupDir).at(-1);
  if (!newest) return null;
  const file = join(backupDir, newest);
  return { file, ...verifyBackupFile(file) };
}
