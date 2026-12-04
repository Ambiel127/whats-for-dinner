import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { openReadOnly, type Db } from './connection.js';
import { listMigrations, migrate } from './migrate.js';

// Compare SQLite's parsed metadata plus normalized table definitions. SQLite
// PRAGMAs omit CHECK constraints, so column/index metadata alone is insufficient.
function normalizeDefinition(sql: string | null): string | null {
  if (sql === null) return null;
  let normalized = '';
  let quote = '';
  let pendingSpace = false;
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i] ?? '';
    const next = sql[i + 1] ?? '';
    if (quote !== '') {
      normalized += char;
      if (char === quote && next === quote) normalized += sql[++i] ?? '';
      else if (char === quote) quote = '';
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      if (pendingSpace && normalized.length > 0) normalized += ' ';
      pendingSpace = false;
      quote = char;
      normalized += char;
      continue;
    }
    if (char === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++;
      pendingSpace = true;
      continue;
    }
    if (char === '/' && next === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i++;
      pendingSpace = true;
      continue;
    }
    if (/\s/.test(char)) {
      pendingSpace = true;
      continue;
    }
    if (pendingSpace && normalized.length > 0 && !/[(),]/.test(char) && !/[(),]$/.test(normalized)) normalized += ' ';
    pendingSpace = false;
    normalized += char;
  }
  return normalized.trim();
}

function structure(db: Db): unknown {
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as { name: string }[];
  return {
    tables: tables.map(({ name }) => ({
      name,
      definition: normalizeDefinition(
        (
          db
            .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?")
            .get(name) as { sql: string | null }
        ).sql,
      ),
      columns: db.prepare('SELECT * FROM pragma_table_xinfo(?)').all(name),
      foreignKeys: db.prepare('SELECT * FROM pragma_foreign_key_list(?)').all(name),
      indexes: (
        db
          .prepare('SELECT name, "unique", origin, partial FROM pragma_index_list(?) ORDER BY name')
          .all(name) as { name: string }[]
      ).map((index) => ({
        ...index,
        columns: db.prepare('SELECT * FROM pragma_index_xinfo(?)').all(index.name),
        sql: db.prepare('SELECT sql FROM sqlite_master WHERE name=?').get(index.name),
      })),
    })),
    extraObjects: db
      .prepare(
        "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('trigger', 'view') ORDER BY type, name",
      )
      .all(),
  };
}

/** Read-only application validation shared by scheduled backup and restore. */
export function validateDatabase(db: Db, current = false): void {
  const integrity = db.pragma('integrity_check') as { integrity_check: string }[];
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok')
    throw new Error('SQLite integrity check failed');
  if ((db.pragma('foreign_key_check') as unknown[]).length !== 0)
    throw new Error('SQLite foreign key check failed');
  const migrations = listMigrations();
  if (migrations.length !== 6 || migrations.some((m, i) => m.version !== i + 1))
    throw new Error('Restore requires immutable migrations 1–6');
  const rows = db.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all() as {
    version: number;
    name: string;
  }[];
  if (
    rows.length < 1 ||
    rows.length > migrations.length ||
    (current && rows.length !== migrations.length)
  )
    throw new Error('Unsupported application schema version');
  const expected = new Database(':memory:');
  try {
    for (const [i, row] of rows.entries()) {
      const migration = migrations[i];
      if (!migration || migration.version !== row.version || migration.name !== row.name)
        throw new Error('Invalid migration sequence/name');
      expected.exec(migration.sql);
    }
    if (JSON.stringify(structure(db)) !== JSON.stringify(structure(expected)))
      throw new Error('Application schema structure mismatch');
  } finally {
    expected.close();
  }
}

export function validateDatabaseFile(
  file: string,
  current = false,
): { ok: boolean; detail: string } {
  let db: Db | undefined;
  try {
    db = openReadOnly(file);
    validateDatabase(db, current);
    return { ok: true, detail: 'ok' };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  } finally {
    db?.close();
  }
}

/** VACUUM INTO reads a consistent SQLite snapshot including committed WAL. */
export function snapshotDatabase(source: string, destination: string): void {
  const db = openReadOnly(source);
  try {
    db.prepare('VACUUM INTO ?').run(destination);
  } finally {
    db.close();
  }
}

/** Only ever pass an owned, isolated SQLite snapshot here. */
export function upgradeSnapshot(file: string): void {
  const db = new Database(file);
  try {
    validateDatabase(db);
    db.pragma('foreign_keys = ON');
    migrate(db);
    db.pragma('journal_mode = DELETE');
    validateDatabase(db, true);
  } finally {
    db.close();
  }
}

export function verifyApplicationBackup(file: string): { ok: boolean; detail: string } {
  let directory: string | undefined;
  try {
    directory = mkdtempSync(join(tmpdir(), 'wfd-backup-check-'));
    const snapshot = join(directory, 'snapshot.db');
    snapshotDatabase(file, snapshot);
    upgradeSnapshot(snapshot);
    return { ok: true, detail: 'ok' };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  } finally {
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
}
