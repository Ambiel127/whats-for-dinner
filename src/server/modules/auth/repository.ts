import type { Db } from '../../db/connection.js';

export type SessionRow = {
  id: string;
  username: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
};

export type SessionRecord = {
  id: string;
  username: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
};

function toSession(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    username: row.username,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  };
}

export function insertSession(
  db: Db,
  session: { id: string; username: string; createdAt: string; expiresAt: string },
): void {
  db.prepare(
    `INSERT INTO sessions (id, username, created_at, last_seen_at, expires_at, revoked_at)
     VALUES (@id, @username, @createdAt, @createdAt, @expiresAt, NULL)`,
  ).run(session);
}

export function findSessionById(db: Db, id: string): SessionRecord | null {
  const row = db
    .prepare('SELECT * FROM sessions WHERE id = ?')
    .get(id) as SessionRow | undefined;
  return row ? toSession(row) : null;
}

export function touchSession(
  db: Db,
  id: string,
  lastSeenAt: string,
  expiresAt: string,
): void {
  db.prepare(
    'UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?',
  ).run(lastSeenAt, expiresAt, id);
}

export function revokeSession(db: Db, id: string, revokedAt: string): void {
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(
    revokedAt,
    id,
  );
}

/** 清理已过期或已撤销的会话行。登录时顺带执行，避免表无限增长。 */
export function pruneSessions(db: Db, nowIso: string): number {
  const info = db
    .prepare('DELETE FROM sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL')
    .run(nowIso);
  return info.changes;
}
