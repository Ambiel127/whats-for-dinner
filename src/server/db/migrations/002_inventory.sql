-- 002_inventory.sql
-- 规范化食材、别名与逐件库存。
-- 库存按实物/批次逐行记录，绝不跨批次合并；数量归零只隐藏，不删除。

CREATE TABLE ingredients
  -- 规范化食材（「常用食材记忆」）。它是 M3 推荐匹配的锚点，不是分类目录：
  -- 库存的 display_name 保留用户原样输入（含品牌规格），系统匹配只用
  -- inventory_items.ingredient_id → ingredients.name。
  -- 唯一写入口是用户手动录入（ensureIngredientForName）；菜谱侧（M3）与
  -- OCR 侧（M5）只能解析、不得创建，否则一次批量导入就会灌满噪声条目。
(
  id            TEXT PRIMARY KEY,
  -- 规范名。唯一性由服务端归一化后保证（全角转半角、折叠空白、trim）；
  -- UNIQUE 约束只作精确重复的兜底，不是匹配规则本身。
  name          TEXT NOT NULL UNIQUE,
  -- 该食材的默认库存单位，录入时预填
  default_unit  TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE ingredient_aliases
  -- 食材别名。M2 不读写，留给 M3 匹配阶梯的第 2 级（别名精确相等）。
(
  -- 别名文本（主键即唯一）
  alias         TEXT PRIMARY KEY,
  -- 归属的规范化食材；删食材时级联删除其别名
  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE
);

CREATE TABLE inventory_items
  -- 一件实际商品/批次一行，绝不跨批次合并。
  -- 数量为零时保留记录、从当前库存列表隐藏；有历史关联时不可物理删除。
(
  id              TEXT PRIMARY KEY,
  -- 用户看到的那一行商品名，原样保留（含品牌、包装规格等噪声）
  display_name    TEXT NOT NULL,
  -- 规范化食材关联。null = 未匹配（M3 表现为「缺少食材」）。
  -- 删食材时置空，不级联删除库存。
  ingredient_id   TEXT REFERENCES ingredients(id) ON DELETE SET NULL,
  -- 近似数量，允许小数（半盒、500g）。CHECK 保证永不为负；
  -- 扣减超量由服务层钳制，不靠约束兜底。
  quantity        REAL NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit            TEXT NOT NULL,
  -- 生产日期，ISO 日期，可选（非 MVP 必填）
  production_date TEXT,
  -- 到期日，ISO 日期，可选。主要推荐日期；空值参与推荐但不参与临期排序。
  expiry_date     TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

-- 临期排序：列表按 expiry_date 升序、无到期日最后
CREATE INDEX idx_inventory_expiry ON inventory_items(expiry_date);

-- M2 新增：按规范化食材查询库存。推荐匹配（M3）会按 ingredient_id 找
-- 「库存里有没有这个食材」，这个索引让那次查询不必全表扫描。
CREATE INDEX idx_inventory_ingredient ON inventory_items(ingredient_id);
