-- 003_consumption.sql
-- 扣减与撤销事件。历史行永不删除；撤销写新事件并翻转状态，不覆盖原记录。
-- 现在建立（而非推迟到 M4）是为了让"M0 迁移可前向演进、不回改"这一约束
-- 从第一次上线就成立。

CREATE TABLE consumption_events (
  id                TEXT PRIMARY KEY,
  recipe_id         TEXT,                -- 可为空：非菜谱场景的扣减
  recipe_source     TEXT,                -- 来源标识，用于展示而不存正文
  recipe_title      TEXT,
  status            TEXT NOT NULL CHECK (status IN ('applied', 'undone')),
  reverses_event_id TEXT REFERENCES consumption_events(id),
  occurred_at       TEXT NOT NULL
);

CREATE TABLE consumption_event_items (
  event_id          TEXT NOT NULL REFERENCES consumption_events(id) ON DELETE CASCADE,
  inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
  quantity          REAL NOT NULL CHECK (quantity >= 0),  -- 正数量；方向由事件表达
  unit              TEXT NOT NULL,
  PRIMARY KEY (event_id, inventory_item_id)
);

CREATE INDEX idx_consumption_occurred ON consumption_events(occurred_at);
