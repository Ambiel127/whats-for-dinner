-- 002_inventory.sql
-- 规范化食材、别名与逐件库存。
-- 库存按实物/批次逐行记录，绝不跨批次合并；数量归零只隐藏，不删除。

CREATE TABLE ingredients (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  default_unit  TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE ingredient_aliases (
  alias         TEXT PRIMARY KEY,
  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE
);

CREATE TABLE inventory_items (
  id              TEXT PRIMARY KEY,
  display_name    TEXT NOT NULL,
  ingredient_id   TEXT REFERENCES ingredients(id) ON DELETE SET NULL,
  quantity        REAL NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit            TEXT NOT NULL,
  production_date TEXT,                 -- ISO 日期，可选
  expiry_date     TEXT,                 -- ISO 日期，可选
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE INDEX idx_inventory_expiry ON inventory_items(expiry_date);
