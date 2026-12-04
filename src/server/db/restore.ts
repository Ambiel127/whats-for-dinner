import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  snapshotDatabase,
  upgradeSnapshot,
  validateDatabaseFile,
  verifyApplicationBackup,
} from './validate.js';

function assertValid(file: string, current = false): void {
  const result = validateDatabaseFile(file, current);
  if (!result.ok) throw new Error(result.detail);
}

function reserve(file: string): void {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    if (lstatSync(`${file}${suffix}`, { throwIfNoEntry: false }))
      throw new Error('Snapshot sidecar collision');
  }
  closeSync(openSync(file, 'wx', 0o600));
}

function sameFile(a: string, b: string): boolean {
  const left = statSync(a);
  const right = statSync(b);
  return realpathSync(a) === realpathSync(b) || (left.dev === right.dev && left.ino === right.ino);
}

/** Offline only. The lock coordinates restore tools, not arbitrary SQLite writers. */
export function restoreDatabase(source: string, directory: string, force: boolean): string {
  mkdirSync(directory, { recursive: true });
  const target = realpathSync(directory);
  const lock = join(target, '.restore.lock');
  const fd = openSync(lock, 'wx', 0o600); // never remove another process's lock
  const lockIdentity = fstatSync(fd);
  const owned: string[] = [];
  let preserved: string | undefined;
  let replacing = false;
  const dest = join(target, 'app.db');
  try {
    writeFileSync(fd, `${process.pid}\n`);
    const from = realpathSync(source);
    if (!statSync(from).isFile()) throw new Error('Source must be a completed SQLite backup file');
    const paths = [dest, `${dest}-wal`, `${dest}-shm`];
    for (const path of paths) {
      if (!existsSync(path) && !lstatSync(path, { throwIfNoEntry: false })) continue;
      if (lstatSync(path).isSymbolicLink() || !statSync(path).isFile() || sameFile(from, path))
        throw new Error('Unsafe source/target alias or target entity');
    }
    if (!force && readdirSync(target).some((name) => name !== '.restore.lock'))
      throw new Error('Target is not empty; offline overwrite requires --force');
    if (!existsSync(dest) && paths.slice(1).some(existsSync))
      throw new Error('Orphan SQLite sidecars; refusing overwrite');
    const staging = join(target, `.restore-${randomUUID()}.db`);
    reserve(staging);
    owned.push(staging, `${staging}-wal`, `${staging}-shm`, `${staging}-journal`);
    snapshotDatabase(from, staging);
    upgradeSnapshot(staging);
    assertValid(staging, true);
    if (existsSync(dest)) {
      preserved = join(target, `app.db.pre-restore-${randomUUID()}`);
      reserve(preserved);
      // Keep incomplete snapshots too: diagnostics/recovery must not be erased.
      snapshotDatabase(dest, preserved);
      assertValid(preserved);
    }
    replacing = true;
    for (const path of paths.slice(1)) rmSync(path, { force: true });
    renameSync(staging, dest);
    assertValid(dest, true);
    return preserved ?? '';
  } catch (error) {
    if (preserved || replacing) {
      const diagnostic = join(target, `.restore-failed-${randomUUID()}.txt`);
      writeFileSync(
        diagnostic,
        `Restore failed. Preserved snapshot: ${preserved ?? 'none'}\n${error instanceof Error ? error.message : String(error)}\nStop all writers before manual rollback.\n`,
        { flag: 'wx', mode: 0o600 },
      );
    }
    throw error;
  } finally {
    try {
      for (const file of owned) rmSync(file, { force: true });
    } finally {
      closeSync(fd);
      const currentLock = lstatSync(lock, { throwIfNoEntry: false });
      if (currentLock?.dev === lockIdentity.dev && currentLock.ino === lockIdentity.ino)
        rmSync(lock);
    }
  }
}

export function restoreMain(argv: string[]): void {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg || !['--list', '--check', '--from', '--to', '--force'].includes(arg) || args.has(arg))
      throw new Error('Unknown or duplicate argument');
    if (['--check', '--from', '--to'].includes(arg)) {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`);
      args.set(arg, value);
    } else args.set(arg, 'true');
  }
  if ((args.has('--list') || args.has('--check')) && args.size !== 1)
    throw new Error('list/check cannot be combined with restore arguments');
  const backupDir = resolve(process.env.BACKUP_DIR ?? 'backups');
  const backups = existsSync(backupDir)
    ? readdirSync(backupDir)
        .filter((name) => /^app-.*\.db$/.test(name))
        .sort()
    : [];
  if (args.has('--list')) {
    for (const name of backups)
      process.stdout.write(
        `${name}: ${JSON.stringify(verifyApplicationBackup(join(backupDir, name)))}\n`,
      );
    return;
  }
  const check = args.get('--check');
  if (check) {
    const result = verifyApplicationBackup(resolve(check));
    if (!result.ok) throw new Error(result.detail);
    process.stdout.write('OK\n');
    return;
  }
  const source =
    args.get('--from') ?? (backups.at(-1) ? join(backupDir, backups.at(-1) ?? '') : undefined);
  if (!source) throw new Error('No completed backup found; use --from');
  const directory = args.get('--to') ?? mkdtempSync(join(tmpdir(), 'wfd-restore-drill-'));
  const preserved = restoreDatabase(resolve(source), resolve(directory), args.has('--force'));
  process.stdout.write(
    `Restored to ${resolve(directory)}${preserved ? `; preserved: ${preserved}` : ''}\n`,
  );
}
