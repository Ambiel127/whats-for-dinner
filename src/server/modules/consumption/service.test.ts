import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConsumptionInput } from '../../../shared/schemas.js';
import { openDatabase, type Db } from '../../db/connection.js';
import { listMigrations, migrate } from '../../db/migrate.js';
import { ConflictError, ValidationError } from '../../http/errors.js';
import { createInventoryItem, updateInventoryItem } from '../inventory/service.js';
import { confirmConsumption, undoConsumption, type ConsumptionDeps } from './service.js';
import * as repository from './repository.js';

let db: Db | undefined;
let root: string | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  db?.close();
  db = undefined;
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  root = undefined;
});

function setup() {
  root = mkdtempSync(join(tmpdir(), 'wfd-consumption-service-'));
  const file = join(root, 'app.db');
  db = openDatabase(file);
  migrate(db);
  const deps: ConsumptionDeps = {
    db,
    now: () => new Date('2026-10-16T00:00:00.000Z'),
    newId: randomUUID,
  };
  const item = createInventoryItem(deps, { displayName: '番茄', quantity: 2, unit: '个' });
  const input: ConsumptionInput = {
    idempotencyKey: randomUUID(),
    recipeId: null,
    recipeSource: null,
    recipeTitle: null,
    items: [{ inventoryItemId: item.id, quantity: 5, unit: '个' }],
  };
  return { deps, item, input, file };
}

function quantity(db: Db, id: string): number {
  return (
    db.prepare('SELECT quantity FROM inventory_items WHERE id = ?').get(id) as { quantity: number }
  ).quantity;
}

function eventCount(db: Db): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM consumption_events').get() as { n: number }).n;
}

describe('consumption service', () => {
  it('只记录实际量；手动更正后撤销只加回实际量，不重算库存', () => {
    const { deps, item, input } = setup();
    const event = confirmConsumption(deps, input);
    expect(event.items[0]?.quantity).toBe(2);
    expect(quantity(deps.db, item.id)).toBe(0);
    updateInventoryItem(deps, item.id, { quantity: 9 });
    const undo = undoConsumption(deps, event.id);
    expect(undo.items).toEqual(event.items);
    expect(quantity(deps.db, item.id)).toBe(11);
    expect(confirmConsumption(deps, input)).toEqual({ ...event, status: 'undone' });
    expect(quantity(deps.db, item.id)).toBe(11);
    expect(eventCount(deps.db)).toBe(2);
  });

  it('事件写入失败回滚库存并释放 key，原请求可安全重试', () => {
    const { deps, item, input } = setup();
    // 在事件/key 已插入、库存已变更之后，使明细 SQL 真正失败。
    deps.db.exec(`
      CREATE TEMP TRIGGER reject_consumption_items BEFORE INSERT ON consumption_event_items
      BEGIN
        SELECT RAISE(ABORT, 'injected event item failure');
      END;
    `);
    expect(() => confirmConsumption(deps, input)).toThrow('injected event item failure');
    expect(quantity(deps.db, item.id)).toBe(2);
    expect(eventCount(deps.db)).toBe(0);
    expect(
      deps.db
        .prepare('SELECT * FROM consumption_events WHERE idempotency_key = ?')
        .get(input.idempotencyKey),
    ).toBeUndefined();
    deps.db.exec('DROP TRIGGER reject_consumption_items');
    const retried = confirmConsumption(deps, input);
    expect(retried.items[0]?.quantity).toBe(2);
    expect(quantity(deps.db, item.id)).toBe(0);
    expect(eventCount(deps.db)).toBe(1);
  });

  it('撤销事件写入失败回滚加回，原扣减仍可撤销', () => {
    const { deps, item, input } = setup();
    const event = confirmConsumption(deps, input);
    expect(() =>
      undoConsumption(
        {
          ...deps,
          newId: () => {
            throw new Error('injected undo failure');
          },
        },
        event.id,
      ),
    ).toThrow('injected undo failure');
    expect(quantity(deps.db, item.id)).toBe(0);
    expect(confirmConsumption(deps, input)).toEqual(event);
    expect(eventCount(deps.db)).toBe(1);
    undoConsumption(deps, event.id);
    expect(quantity(deps.db, item.id)).toBe(2);
  });

  it('直接 service 调用也拒绝重复行和非正数/非有限数量', () => {
    const { deps, item, input } = setup();
    expect(() =>
      confirmConsumption(deps, { ...input, items: [...input.items, ...input.items] }),
    ).toThrow(ValidationError);
    for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        confirmConsumption(deps, {
          ...input,
          items: [{ inventoryItemId: item.id, quantity: invalid, unit: '个' }],
        }),
      ).toThrow(ValidationError);
    }
    expect(quantity(deps.db, item.id)).toBe(2);
    expect(eventCount(deps.db)).toBe(0);
  });

  it('新键读取当前余量，全部为零不记录事件或占键', () => {
    const { deps, item, input } = setup();
    confirmConsumption(deps, {
      ...input,
      items: [{ inventoryItemId: item.id, quantity: 1, unit: '个' }],
    });
    const next = { ...input, idempotencyKey: randomUUID() };
    expect(confirmConsumption(deps, next).items[0]?.quantity).toBe(1);
    const empty = { ...input, idempotencyKey: randomUUID() };
    expect(() => confirmConsumption(deps, empty)).toThrow(ConflictError);
    expect(eventCount(deps.db)).toBe(2);
    updateInventoryItem(deps, item.id, { quantity: 1 });
    expect(confirmConsumption(deps, empty).items[0]?.quantity).toBe(1);
  });

  it('持久化指纹是 SHA256；换连接后仍按原请求量重放，而非实际量', () => {
    const { deps, item, input, file } = setup();
    const original = confirmConsumption(deps, input);
    const row = deps.db
      .prepare('SELECT idempotency_key, request_hash FROM consumption_events WHERE id = ?')
      .get(original.id) as {
      idempotency_key: string;
      request_hash: string;
    };
    expect(row.idempotency_key).toBe(input.idempotencyKey);
    expect(row.request_hash).toMatch(/^[0-9a-f]{64}$/);
    deps.db.close();
    db = openDatabase(file);
    const reopened = { ...deps, db };
    expect(confirmConsumption(reopened, input)).toEqual(original);
    expect(() =>
      confirmConsumption(reopened, {
        ...input,
        items: [{ inventoryItemId: item.id, quantity: 2, unit: '个' }],
      }),
    ).toThrow(ConflictError);
    expect(quantity(db, item.id)).toBe(0);
    expect(eventCount(db)).toBe(1);
  });

  it('006 前向迁移保留旧事件，旧键/指纹为 NULL 且允许多个 NULL', () => {
    root = mkdtempSync(join(tmpdir(), 'wfd-consumption-migration-'));
    db = openDatabase(join(root, 'app.db'));
    const migrations = listMigrations();
    for (const migration of migrations.filter((entry) => entry.version < 6)) db.exec(migration.sql);
    const record = db.prepare(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
    );
    for (const migration of migrations.filter((entry) => entry.version < 6)) {
      record.run(migration.version, migration.name, '2026-10-15T00:00:00.000Z');
    }
    const insert = db.prepare(
      "INSERT INTO consumption_events (id, status, occurred_at) VALUES (?, 'applied', ?)",
    );
    insert.run('old-1', '2026-10-15T00:00:00.000Z');
    insert.run('old-2', '2026-10-15T00:00:00.000Z');
    expect(migrate(db)).toEqual([6]);
    expect(
      db
        .prepare('SELECT id, idempotency_key, request_hash FROM consumption_events ORDER BY id')
        .all(),
    ).toEqual([
      { id: 'old-1', idempotency_key: null, request_hash: null },
      { id: 'old-2', idempotency_key: null, request_hash: null },
    ]);
    expect(migrate(db)).toEqual([]);
    const key = randomUUID();
    const bindKey = db.prepare('UPDATE consumption_events SET idempotency_key = ? WHERE id = ?');
    bindKey.run(key, 'old-1');
    expect(() => bindKey.run(key, 'old-2')).toThrow(
      'UNIQUE constraint failed: consumption_events.idempotency_key',
    );
  });
});


it('undo unit conflict rejects every line atomically and preserves original history', () => {
  const { deps, item, input } = setup();
  const second = createInventoryItem(deps, { displayName: '鸡蛋', quantity: 3, unit: '个' });
  input.items = [
    { inventoryItemId: item.id, quantity: 1, unit: '个' },
    { inventoryItemId: second.id, quantity: 1, unit: '个' },
  ];
  const event = confirmConsumption(deps, input);
  updateInventoryItem(deps, second.id, { unit: '盒' });
  const before = deps.db.serialize();
  expect(() => undoConsumption(deps, event.id)).toThrow(ConflictError);
  expect(deps.db.serialize().equals(before)).toBe(true);
  expect(quantity(deps.db, item.id)).toBe(1);
  expect(eventCount(deps.db)).toBe(1);
  expect(confirmConsumption(deps, input)).toEqual(event);
  updateInventoryItem(deps, second.id, { unit: '个' });
  undoConsumption(deps, event.id);
  expect(quantity(deps.db, item.id)).toBe(2);
  expect(quantity(deps.db, second.id)).toBe(3);
});

it('a missing undo target rejects the entire event without altering stock or history', () => {
  const { deps, item, input } = setup();
  const second = createInventoryItem(deps, { displayName: '鸡蛋', quantity: 3, unit: '个' });
  input.items = [
    { inventoryItemId: item.id, quantity: 1, unit: '个' },
    { inventoryItemId: second.id, quantity: 1, unit: '个' },
  ];
  const event = confirmConsumption(deps, input);
  const readStock = repository.getInventoryStock;
  // Public deletion is FK/history-protected; inject a missing repository result
  // to exercise the defensive boundary without constructing a corrupt database.
  vi.spyOn(repository, 'getInventoryStock').mockImplementation((db, id) =>
    id === second.id ? null : readStock(db, id));
  const before = deps.db.serialize();
  expect(() => undoConsumption(deps, event.id)).toThrow(ConflictError);
  expect(deps.db.serialize().equals(before)).toBe(true);
});
