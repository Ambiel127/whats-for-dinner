import type { Db } from '../../db/connection.js';

/**
 * 推荐模块的仓储：唯一接触 SQL 的地方。
 *
 * 「最近做过」标记的数据源是 `consumption_events`（003 迁移已建表）。
 * M3 只读这条路径：M4 才写入扣减/撤销事件，因此在此之前查询结果恒为空，
 * 标记恒为 `null`——这是真实答案，不是占位实现。
 *
 * 判定规则（父 `prd.md`）：固定 14 天；撤销时同步取消标记；不隐藏、不改排序。
 * 用 `reverses_event_id` 反查而不是靠撤销事件自带 `recipe_id`，这样无论
 * 撤销事件是否携带菜谱引用，标记都能正确取消。
 */

/** 该菜谱最近一次**仍然生效**的扣减时间；没有或已撤销则返回 null。 */
export function findLatestAppliedEventAt(db: Db, recipeId: string): string | null {
  const row = db
    .prepare(
      `SELECT e.occurred_at AS occurredAt
         FROM consumption_events e
        WHERE e.recipe_id = ?
          AND e.status = 'applied'
          AND NOT EXISTS (
            SELECT 1 FROM consumption_events r
             WHERE r.reverses_event_id = e.id AND r.status = 'undone'
          )
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT 1`,
    )
    .get(recipeId) as { occurredAt: string } | undefined;
  return row?.occurredAt ?? null;
}
