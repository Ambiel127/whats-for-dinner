import type { Recipe } from '../../../../shared/schemas.js';

/**
 * 菜谱来源边界（`design.md` §3、§4.2）。
 *
 * 服务层只依赖这个接口，不认识任何供应商的字段格式。v1.0 只有本地原创菜谱
 * 一种实现；M6 接入外部 API 时新增一个 adapter，不改动库存模型与推荐逻辑。
 *
 * 重要：**来源没有明确授权时，不得把内容写入 SQLite 或备份**。
 * 「API 返回了某个字段」不等于「取得了存储权」。
 */
export type RecipeSource = {
  /** 供应商标识，如 `local`。 */
  readonly provider: string;
  list(): Promise<Recipe[]>;
  getById(id: string): Promise<Recipe | null>;
};

/**
 * M0 的占位实现：不含任何菜谱数据。真正的本地原创菜谱内容属于 M3。
 * 它存在的意义是把边界先固定下来，避免之后把来源逻辑写进推荐服务。
 */
export function createLocalRecipeSource(): RecipeSource {
  return {
    provider: 'local',
    list: async () => [],
    getById: async () => null,
  };
}
