-- 003_consumption.sql
-- 扣减与撤销事件。历史行永不删除；撤销写新事件并翻转状态，不覆盖原记录。
-- 现在建立（而非推迟到 M4）是为了让"M0 迁移可前向演进、不回改"这一约束
-- 从第一次上线就成立。
-- 当前库存的唯一真值是 inventory_items.quantity；绝不通过重放事件重算。

CREATE TABLE consumption_events
  -- 一次扣减或撤销。撤销时原事件 status 翻为 'undone'，并新增一条指向它的
  -- 反向事件（reverses_event_id），原记录保留。
(
  id                TEXT PRIMARY KEY,
  -- 关联菜谱，可为空（非菜谱场景的扣减）
  recipe_id         TEXT,
  -- 来源标识，用于展示而不存正文
  recipe_source     TEXT,
  recipe_title      TEXT,
  -- applied = 已扣减；undone = 已被撤销（原记录保留）
  status            TEXT NOT NULL CHECK (status IN ('applied', 'undone')),
  -- 撤销事件指向被撤销的那条扣减事件
  reverses_event_id TEXT REFERENCES consumption_events(id),
  occurred_at       TEXT NOT NULL
);

CREATE TABLE consumption_event_items
  -- 一次事件对每件库存商品实际扣减/加回的数量与单位。
  -- 记录的是「实际移动的量」而非「请求的量」，否则撤销会加回错误的数量。
(
  event_id          TEXT NOT NULL REFERENCES consumption_events(id) ON DELETE CASCADE,
  -- 注意：这里没有 ON DELETE CASCADE——有扣减历史的商品不允许删除
  inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
  -- 正数量；方向由所属事件的语义表达
  quantity          REAL NOT NULL CHECK (quantity >= 0),
  unit              TEXT NOT NULL,
  PRIMARY KEY (event_id, inventory_item_id)
);

CREATE INDEX idx_consumption_occurred ON consumption_events(occurred_at);
