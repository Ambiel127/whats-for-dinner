/**
 * 一次性维护脚本：把迁移文件里的表/字段注释同步进已存在的数据库。
 *
 * 背景：SQLite 没有 COMMENT 语法，但它会把 CREATE TABLE 语句里的 `--` 注释
 * 原样存进 sqlite_master.sql，DBeaver 等工具正是读这里来展示表定义。迁移
 * 一旦记录为 applied 就不会重跑，所以已存在的库需要原地重写 sqlite_master。
 *
 * 用 node:sqlite（而非 better-sqlite3）是因为后者启用了 defensive 模式，
 * 禁止修改 sqlite_master。
 *
 * 用法：node --experimental-sqlite scripts/sync-schema-comments.mjs [dbPath]
 * 安全：先 VACUUM INTO 备份，改完跑 integrity_check，并校验每张表的列集合未变。
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dbPath = resolve(process.argv[2] ?? 'data/app.db');
const migrationsDir = resolve('src/server/db/migrations');

/** 从迁移文件文本中抽出所有 CREATE TABLE 语句（含内部注释）。 */
function extractCreateTables(sqlText) {
  const out = [];
  // 表描述写在「表名与 ( 之间」，正则必须容忍中间夹注释行。
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)(?:\s*--[^\n]*)*\s*\(/gi;
  let m;
  while ((m = re.exec(sqlText)) !== null) {
    const name = m[1];
    let depth = 0;
    let i = m.index + m[0].length - 1; // 指向 '('
    for (; i < sqlText.length; i++) {
      if (sqlText[i] === '(') depth++;
      else if (sqlText[i] === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    out.push({ name, sql: sqlText.slice(m.index, i + 1) });
  }
  return out;
}

const db = new DatabaseSync(dbPath);

// 1. 一致性备份（VACUUM INTO 不会产生 WAL 撕裂快照）
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupPath = join(resolve('data'), `app.db.bak-${stamp}`);
if (existsSync(backupPath)) rmSync(backupPath);
db.exec(`VACUUM INTO '${backupPath.replace(/\\/g, '/')}'`);
console.log(`备份: ${backupPath}`);

// 2. 汇总迁移文件里的权威定义
const wanted = new Map();
for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
  for (const t of extractCreateTables(readFileSync(join(migrationsDir, file), 'utf8'))) {
    wanted.set(t.name, t.sql);
  }
}

const cols = (name) => db.prepare(`PRAGMA table_info(${name})`).all().map((c) => c.name);
const readSql = (name) => db.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(name).sql;

const existing = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
  .all();

// 3. 逐表重写 sqlite_master
db.exec('PRAGMA writable_schema = ON');
let changed = 0;
for (const { name } of existing) {
  const target = wanted.get(name);
  if (!target) {
    console.log(`跳过 ${name}（迁移文件中无定义）`);
    continue;
  }
  const before = cols(name);
  db.prepare("UPDATE sqlite_master SET sql = ? WHERE type='table' AND name = ?").run(target, name);
  const after = cols(name);
  // 列集合必须完全一致——注释以外不得改动结构
  if (before.join(',') !== after.join(',')) {
    throw new Error(`${name} 列集合发生变化，中止：${before} -> ${after}`);
  }
  const hasComment = /--/.test(readSql(name));
  console.log(`${hasComment ? '✅' : '❌'} ${name}（${after.length} 列）`);
  if (hasComment) changed++;
}
db.exec('PRAGMA writable_schema = OFF');

// 4. 强制 SQLite 重新解析 schema
const version = db.prepare('PRAGMA schema_version').get().schema_version;
db.exec(`PRAGMA schema_version = ${version + 1}`);

// 5. 校验
const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check;
const counts = existing
  .map(({ name }) => `${name}=${db.prepare(`SELECT COUNT(*) c FROM ${name}`).get().c}`)
  .join(' ');
console.log(`\nintegrity_check: ${integrity}`);
console.log(`行数: ${counts}`);

db.close();
if (integrity !== 'ok') throw new Error('integrity_check 未通过');
console.log(`\n完成：${changed}/${existing.length} 张表已带注释。`);
