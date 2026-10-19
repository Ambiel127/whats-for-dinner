-- 005_recipes.sql
-- 菜谱目录。只存授权明确的内容（v1.0 = HowToCook 种子 + 用户手动新增）。
-- 不为任何 provider 的原始 payload 预留列：更换数据源不应要求改表
-- （父 design.md §3、§4.2；.trellis/spec/backend/database-guidelines.md → Recipe storage）。

CREATE TABLE recipes
  -- 一道菜一行。只存授权明确的内容（license 非空且已知，写入前由服务层校验）。
  -- 不存 provider 原始 payload：数据源格式不得焊死在表结构里。
(
  id            TEXT PRIMARY KEY,
  -- 菜谱标题（HowToCook 已去掉「的做法」后缀）
  title         TEXT NOT NULL,
  -- 分类，可空（HowToCook 用目录名，手动新增可不填）
  category      TEXT,
  -- 简介，可空
  summary       TEXT,
  -- 来源供应商标识：'howtocook' | 'manual'（M6 可能新增外部 provider）
  provider      TEXT NOT NULL,
  -- 来源内唯一标识；手动新增时由服务端生成
  source_id     TEXT NOT NULL,
  -- 外部来源链接，可空：手动新增没有外部链接
  source_url    TEXT,
  -- 必须原样展示的署名文案
  attribution   TEXT NOT NULL,
  -- 授权标识；缺失或未知不得落库（服务层硬约束）
  license       TEXT NOT NULL,
  -- 图片链接；v1.0 一律为 null（字段保留，后续可加）
  image_url     TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE recipe_ingredients
  -- 菜谱的一条原料。position 保证展示顺序。
  -- ingredient_id 为 null = 未匹配（推荐时表现为「缺少食材」）。
(
  recipe_id       TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  -- 展示顺序（0-based，与 recipe_steps 的 1-based 不同，仅内部排序用）
  position        INTEGER NOT NULL,
  -- 来源原文，用于「不同单位只作参考」的展示
  raw_text        TEXT NOT NULL,
  -- 解析出的食材名（未解析则等于 raw_text）
  name            TEXT NOT NULL,
  -- 规范化食材关联。null = 未匹配。删食材时置空，不级联删除菜谱。
  ingredient_id   TEXT REFERENCES ingredients(id) ON DELETE SET NULL,
  -- 来源用量；解析失败为 null，此时以 raw_text 为准
  source_quantity REAL,
  -- 来源单位；解析失败为 null
  source_unit     TEXT,
  -- 0/1；工具行展示但不参与推荐匹配
  is_tool         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (recipe_id, position)
);

CREATE TABLE recipe_steps
  -- 菜谱的一个烹饪步骤。position 为 1-based，与 DTO 的 index 一致。
(
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  -- 1-based 步骤序号
  position  INTEGER NOT NULL,
  text      TEXT NOT NULL,
  PRIMARY KEY (recipe_id, position)
);

-- 按来源定位（种子重导幂等性检查与 M6 外部来源查询）
CREATE INDEX idx_recipes_provider ON recipes(provider, source_id);

-- 推荐匹配按 ingredient_id 查「哪些菜谱用到了这个食材」
CREATE INDEX idx_recipe_ingredients_ingredient ON recipe_ingredients(ingredient_id);
