import type { Recipe } from '../../../../shared/schemas.js';
import * as recipesService from '../service.js';
import type { RecipeDeps } from '../service.js';

/**
 * 菜谱来源边界（`design.md` §3、§4.2）。
 *
 * 服务层只依赖这个接口，不认识任何供应商的字段格式。v1.0 只有本地菜谱
 * （HowToCook 种子 + 用户手动新增 + JSON 导入）一种实现；M6 接入外部 API 时
 * 新增一个 adapter，不改动库存模型与推荐逻辑。
 *
 * `provider` 是**来源适配器**的标识（`local`），不是某条菜谱的来源；每条菜谱的
 * `source.provider`（`howtocook` / `manual`）来自 `recipes.provider` 列。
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

/** 本地菜谱来源：从 SQLite 读取已授权落库的菜谱。 */
export function createLocalRecipeSource(deps: RecipeDeps): RecipeSource {
  return {
    provider: 'local',
    list: async () => recipesService.listRecipes(deps),
    getById: async (id) => recipesService.findRecipe(deps, id),
  };
}
