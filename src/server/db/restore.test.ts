import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { listMigrations } from './migrate.js';
import { verifyBackupFile } from '../modules/backup/service.js';

// Always compile the actual CLI inputs: never test stale ignored dist files.
beforeAll(() => {
  const build = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc6', '-p', 'tsconfig.build.json'],
    { encoding: 'utf8', timeout: 60000 },
  );
  expect(build.status, build.stderr + build.stdout).toBe(0);
  const assets = spawnSync(process.execPath, ['scripts/copy-runtime-assets.mjs'], {
    encoding: 'utf8',
  });
  expect(assets.status, assets.stderr).toBe(0);
}, 90000);
const roots: string[] = [];
function root(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wfd-restore-test-'));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture(file: string, version = 6): void {
  const db = new Database(file);
  try {
    for (const m of listMigrations().slice(0, version)) {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(
        m.version,
        m.name,
        '2026-01-01T00:00:00Z',
      );
    }
  } finally {
    db.close();
  }
}
function cli(args: string[], patch = '') {
  if (!patch)
    return spawnSync(process.execPath, ['scripts/restore.mjs', ...args], {
      encoding: 'utf8',
      timeout: 20000,
    });
  const url = pathToFileURL(resolve('dist/server/db/restore.js')).href;
  return spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module'; ${patch}; syncBuiltinESMExports(); const {restoreMain}=await import(${JSON.stringify(url)}); try { restoreMain(${JSON.stringify(args)}); } catch(e) { console.error(e.message); process.exitCode=1; }`,
    ],
    { encoding: 'utf8', timeout: 20000 },
  );
}
function restoreArgs(source: string, target: string): string[] {
  return ['--from', source, '--to', target, '--force'];
}

describe('offline restore process contract (build:server first)', () => {
  it('ships only the restore launcher and preserves nested seed assets in Docker context (F02/F07)', () => {
    const dockerfile = readFileSync('Dockerfile', 'utf8');
    const ignored = readFileSync('.dockerignore', 'utf8')
      .split(String.fromCharCode(10))
      .map((line) => line.trim());
    expect(ignored).toContain('/data');
    expect(ignored).toContain('/backups');
    expect(ignored).not.toContain('**/data');
    expect(ignored).not.toContain('data');
    expect(dockerfile).toContain(
      'COPY --from=build /app/scripts/restore.mjs ./scripts/restore.mjs',
    );
    expect(dockerfile).not.toMatch(/COPY.*\/app\/src/);
    expect(dockerfile).not.toMatch(/COPY.*\/app\/scripts\s/);
    expect(readFileSync('dist/server/data/recipes.json').length).toBeGreaterThan(1000);
    expect(readdirSync('dist/server/db/migrations')).toHaveLength(6);
  });

  it.each([1, 2, 3, 4, 5, 6])(
    'validates v%i before migration, leaves source unchanged and restores current schema',
    (version) => {
      const dir = root();
      const source = join(dir, 'source.db');
      fixture(source, version);
      const before = readFileSync(source);
      expect(verifyBackupFile(source)).toEqual({ ok: true, detail: 'ok' });
      const target = join(dir, 'target');
      const result = cli(['--from', source, '--to', target]);
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(readFileSync(source).equals(before)).toBe(true);
      const db = new Database(join(target, 'app.db'), { readonly: true });
      expect(db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get()).toEqual({ v: 6 });
      db.close();
    },
  );

  it.each([1, 2, 3, 4, 5, 6])(
    'rejects malformed v%i before the migration runner can repair anything',
    (version) => {
      const dir = root();
      const source = join(dir, 'source.db');
      fixture(source, version);
      const db = new Database(source);
      try {
        db.exec('ALTER TABLE schema_migrations DROP COLUMN applied_at');
      } finally {
        db.close();
      }
      const before = readFileSync(source);
      expect(cli(['--from', source, '--to', join(dir, 'target')]).status).toBe(1);
      expect(verifyBackupFile(source).ok).toBe(false);
      expect(readFileSync(source).equals(before)).toBe(true);
    },
  );

  it('rejects a missing CHECK constraint before changing immutable source or target', () => {
    const dir = root();
    const source = join(dir, 'source.db');
    const db = new Database(source);
    try {
      for (const migration of listMigrations()) {
        const sql = migration.version === 2
          ? migration.sql.replace('quantity        REAL NOT NULL DEFAULT 0 CHECK (quantity >= 0)', 'quantity        REAL NOT NULL DEFAULT 0')
          : migration.sql;
        db.exec(sql);
        db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(
          migration.version,
          migration.name,
          '2026-01-01T00:00:00Z',
        );
      }
    } finally {
      db.close();
    }
    const target = join(dir, 'target');
    mkdirSync(target);
    const dest = join(target, 'app.db');
    fixture(dest);
    const sourceBefore = readFileSync(source);
    const targetBefore = readFileSync(dest);
    expect(verifyBackupFile(source).ok).toBe(false);
    expect(cli(restoreArgs(source, target)).status).toBe(1);
    expect(readFileSync(source).equals(sourceBefore)).toBe(true);
    expect(readFileSync(dest).equals(targetBefore)).toBe(true);
    expect(readdirSync(target)).toEqual(['app.db']);
  });

  it.each([
    "CREATE TRIGGER unexpected_trigger AFTER INSERT ON ingredients BEGIN SELECT 1; END",
    'CREATE VIEW unexpected_view AS SELECT id FROM ingredients',
  ])('rejects unexpected schema objects before changing source/target: %s', (sql) => {
    const dir = root();
    const source = join(dir, 'source.db');
    fixture(source);
    const db = new Database(source);
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
    const target = join(dir, 'target');
    mkdirSync(target);
    const dest = join(target, 'app.db');
    fixture(dest);
    const sourceBefore = readFileSync(source);
    const targetBefore = readFileSync(dest);
    expect(verifyBackupFile(source).ok).toBe(false);
    expect(cli(restoreArgs(source, target)).status).toBe(1);
    expect(readFileSync(source).equals(sourceBefore)).toBe(true);
    expect(readFileSync(dest).equals(targetBefore)).toBe(true);
    expect(readdirSync(target)).toEqual(['app.db']);
  });

  it('accepts historical table-comment differences without weakening schema checks', () => {
    const dir = root();
    const source = join(dir, 'source.db');
    const db = new Database(source);
    try {
      for (const migration of listMigrations()) {
        db.exec(migration.sql.replace(/--[^\r\n]*/g, ''));
        db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(
          migration.version,
          migration.name,
          '2026-01-01T00:00:00Z',
        );
      }
    } finally {
      db.close();
    }
    expect(verifyBackupFile(source)).toEqual({ ok: true, detail: 'ok' });
  });

  it.each([
    'DROP TABLE sessions',
    'DROP INDEX idx_inventory_ingredient',
    'ALTER TABLE inventory_items DROP COLUMN unit',
    'DELETE FROM schema_migrations WHERE version=3',
    "UPDATE schema_migrations SET name='fake' WHERE version=2",
    "INSERT INTO schema_migrations VALUES (7, 'future', 'now')",
    "INSERT INTO inventory_items VALUES ('bad', 'bad', 'missing', 1, 'x', NULL, NULL, 'now', 'now')",
  ])('rejects malformed application without changing target/source: %s', (sql) => {
    const dir = root();
    const source = join(dir, 'source.db');
    fixture(source);
    const db = new Database(source);
    try {
      db.pragma('foreign_keys=OFF');
      db.exec(sql);
    } finally {
      db.close();
    }
    const target = join(dir, 'target');
    mkdirSync(target);
    const dest = join(target, 'app.db');
    fixture(dest);
    const before = readFileSync(dest);
    const srcBefore = readFileSync(source);
    expect(verifyBackupFile(source).ok).toBe(false);
    expect(cli(restoreArgs(source, target)).status).toBe(1);
    expect(readFileSync(dest).equals(before)).toBe(true);
    expect(readFileSync(source).equals(srcBefore)).toBe(true);
    expect(readdirSync(target)).toEqual(['app.db']);
  });

  it.each(['empty', 'unrelated', 'corrupt'])('rejects %s SQLite source', (kind) => {
    const dir = root();
    const source = join(dir, 'source.db');
    if (kind === 'corrupt') writeFileSync(source, 'not SQLite');
    else {
      const db = new Database(source);
      if (kind === 'unrelated') db.exec('CREATE TABLE other (id TEXT)');
      db.close();
    }
    expect(cli(['--check', source]).status).toBe(1);
    expect(verifyBackupFile(source).ok).toBe(false);
  });

  it('rejects every nonempty target by default, aliases, orphan sidecars and preexisting locks', () => {
    const dir = root();
    const source = join(dir, 'source.db');
    fixture(source);
    const target = join(dir, 'target');
    mkdirSync(target);
    writeFileSync(join(target, 'unrelated'), 'keep');
    expect(cli(['--from', source, '--to', target]).status).toBe(1);
    const dest = join(target, 'app.db');
    linkSync(source, dest);
    expect(cli(restoreArgs(source, target)).status).toBe(1);
    rmSync(dest);
    writeFileSync(`${dest}-wal`, 'orphan');
    expect(cli(restoreArgs(source, target)).status).toBe(1);
    expect(readFileSync(`${dest}-wal`, 'utf8')).toBe('orphan');
    writeFileSync(join(target, '.restore.lock'), 'other-owner');
    expect(cli(restoreArgs(source, target)).status).toBe(1);
    expect(readFileSync(join(target, '.restore.lock'), 'utf8')).toBe('other-owner');
  });

  it('snapshots committed WAL from source and preserves committed WAL in old target', () => {
    const dir = root();
    const source = join(dir, 'source.db');
    fixture(source);
    const target = join(dir, 'target');
    mkdirSync(target);
    const dest = join(target, 'app.db');
    fixture(dest);
    const sourceDb = new Database(source);
    const writer = spawnSync(process.execPath, [
      '--input-type=module',
      '-e',
      `import Database from 'better-sqlite3'; const db=new Database(${JSON.stringify(dest)}); db.pragma('journal_mode=WAL'); db.pragma('wal_autocheckpoint=0'); db.prepare('INSERT INTO ingredients VALUES (?, ?, ?, ?)').run('old','old','[]','now'); process.exit(0);`,
    ]);
    expect(writer.status).toBe(0);
    expect(existsSync(`${dest}-wal`)).toBe(true);
    try {
      sourceDb.pragma('journal_mode=WAL');
      sourceDb.pragma('wal_autocheckpoint=0');
      sourceDb
        .prepare('INSERT INTO ingredients VALUES (?, ?, ?, ?)')
        .run('new', 'new', '[]', 'now');
      const mainBefore = readFileSync(source);
      const walBefore = readFileSync(`${source}-wal`);
      const result = cli(restoreArgs(source, target));
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(readFileSync(source).equals(mainBefore)).toBe(true);
      expect(readFileSync(`${source}-wal`).equals(walBefore)).toBe(true);
      const kept = readdirSync(target).find((name) => name.startsWith('app.db.pre-restore-'));
      expect(kept).toBeDefined();
      for (const [file, id] of [
        [dest, 'new'],
        [join(target, kept ?? ''), 'old'],
      ]) {
        const db = new Database(file ?? '', { readonly: true });
        expect(db.prepare('SELECT id FROM ingredients').get()).toEqual({ id });
        db.close();
      }
    } finally {
      sourceDb.close();
    }
  });

  it.each(['snapshot', 'preserve', 'replace', 'final'])(
    'keeps recoverable artifacts at %s failure',
    (phase) => {
      const dir = root();
      const source = join(dir, 'source.db');
      fixture(source);
      const target = join(dir, 'target');
      mkdirSync(target);
      const dest = join(target, 'app.db');
      fixture(dest);
      const before = readFileSync(dest);
      const patch =
        phase === 'snapshot'
          ? `const original=fs.openSync; fs.openSync=(p,...args)=>{if(String(p).includes('.restore-') && String(p).endsWith('.db')) throw Error('staging failure'); return original(p,...args)}`
          : phase === 'preserve'
            ? `const original=fs.openSync; fs.openSync=(p,...args)=>{if(String(p).includes('.pre-restore-')) throw Error('preserve failure'); return original(p,...args)}`
            : phase === 'replace'
              ? `fs.renameSync=()=>{throw Error('replacement failure')}`
              : `const original=fs.renameSync; fs.renameSync=(a,b)=>{original(a,b); fs.writeFileSync(b,'injected final failure')}`;
      expect(cli(restoreArgs(source, target), patch).status).toBe(1);
      expect(existsSync(join(target, '.restore.lock'))).toBe(false);
      expect(readdirSync(target).some((name) => /^\.restore-.*\.db$/.test(name))).toBe(false);
      if (phase !== 'final') expect(readFileSync(dest).equals(before)).toBe(true);
      if (phase === 'replace' || phase === 'final') {
        const kept = readdirSync(target).find((name) => name.startsWith('app.db.pre-restore-'));
        expect(verifyBackupFile(join(target, kept ?? '')).ok).toBe(true);
        expect(readdirSync(target).some((name) => name.startsWith('.restore-failed-'))).toBe(true);
      }
    },
  );

  it('does not release a replacement lock it no longer owns', () => {
    const dir = root();
    const source = join(dir, 'source.db');
    fixture(source);
    const target = join(dir, 'target');
    mkdirSync(target);
    fixture(join(target, 'app.db'));
    const lock = join(target, '.restore.lock');
    const patch = `const rename=fs.renameSync; fs.renameSync=(from,to)=>{rename(from,to); const lock=${JSON.stringify(lock)}; fs.unlinkSync(lock); fs.writeFileSync(lock,'replacement-owner',{flag:'wx'});}`;
    const result = cli(restoreArgs(source, target), patch);
    expect(result.status).toBe(0);
    expect(readFileSync(lock, 'utf8')).toBe('replacement-owner');
  });

  it('serializes different real-directory aliases across processes and never steals locks', async () => {
    const dir = root();
    const source = join(dir, 'source.db');
    fixture(source);
    const target = join(dir, 'target');
    mkdirSync(target);
    const ready = join(dir, 'ready');
    const release = join(dir, 'release');
    const moduleUrl = pathToFileURL(resolve('dist/server/db/restore.js')).href;
    const code = `import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module'; const original=fs.openSync; fs.openSync=(p,...a)=>{ const fd=original(p,...a); if(String(p).endsWith('.restore.lock')) { fs.writeFileSync(${JSON.stringify(ready)},'ready'); const limit=Date.now()+10000; while(!fs.existsSync(${JSON.stringify(release)}) && Date.now()<limit) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10); } return fd; }; syncBuiltinESMExports(); const {restoreMain}=await import(${JSON.stringify(moduleUrl)}); restoreMain(${JSON.stringify(restoreArgs(source, target))});`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'ignore' });
    const completed = new Promise<number | null>((resolveExit) => child.on('exit', resolveExit));
    try {
      for (let i = 0; i < 200 && !existsSync(ready); i++)
        await new Promise((r) => setTimeout(r, 20));
      expect(existsSync(ready)).toBe(true);
      const alias = join(dir, 'alias');
      symlinkSync(target, alias, 'junction');
      expect(cli(restoreArgs(source, alias)).status).toBe(1);
      expect(cli(restoreArgs(source, join(target, '..', 'target'))).status).toBe(1);
      expect(existsSync(join(target, '.restore.lock'))).toBe(true);
    } finally {
      writeFileSync(release, 'release');
      await completed;
    }
    expect(existsSync(join(target, '.restore.lock'))).toBe(false);
  });

  it.each([
    ['--wat'],
    ['--to'],
    ['--from', '--force'],
    ['--list', '--force'],
    ['--force', '--force'],
  ])('strictly rejects malformed args %j', (...args) => {
    expect(cli(args).status).toBe(1);
  });
});
