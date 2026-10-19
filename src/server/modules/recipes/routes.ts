import type { FastifyInstance } from 'fastify';
import {
  IdParamSchema,
  RecipeImportInputSchema,
  RecipeImportRequestSchema,
  RecipeImportResultSchema,
  RecipeSchema,
  type RecipeImportRequest,
} from '../../../shared/schemas.js';
import { NotFoundError, ValidationError } from '../../http/errors.js';
import * as recipesService from './service.js';
import type { RecipeDeps } from './service.js';
import type { RecipeSource } from './sources/local.js';

/**
 * 菜谱的 HTTP 表面：方法、路径、解析、委派。不写业务规则。
 *
 * 列表/详情走 `RecipeSource` 边界；写入（手动新增、JSON 导入）走服务层唯一
 * 的 `writeRecipe`。鉴权由 `http/auth-plugin.ts` 统一施加。
 */
export function registerRecipeRoutes(
  app: FastifyInstance,
  deps: RecipeDeps & { source: RecipeSource },
): void {
  app.get('/api/recipes', async () => {
    return RecipeSchema.array().parse(await deps.source.list());
  });

  app.get('/api/recipes/:id', async (req) => {
    const { id } = parseIdParam(req.params);
    const recipe = await deps.source.getById(id);
    if (!recipe) throw new NotFoundError('recipe', id);
    return RecipeSchema.parse(recipe);
  });

  app.post('/api/recipes', (req, reply) => {
    const parsed = RecipeImportInputSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ValidationError(issue?.message ?? '请检查填写的内容', {
        field: issue?.path.join('.'),
      });
    }

    const record = recipesService.writeRecipe(deps, parsed.data);
    req.log.info({ recipeId: record.id, provider: record.source.provider }, 'recipe created');
    return reply.status(201).send(RecipeSchema.parse(recipesService.getRecipe(deps, record.id)));
  });

  app.post('/api/recipes/import', (req) => {
    const parsed = RecipeImportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ValidationError(issue?.message ?? '导入内容不是合法的菜谱 JSON', {
        field: issue?.path.join('.'),
      });
    }

    const result = recipesService.importRecipes(deps, normalizeImportItems(parsed.data));
    req.log.info(
      { imported: result.imported, failed: result.failures.length },
      'recipes imported',
    );
    return RecipeImportResultSchema.parse(result);
  });
}

/** 接受单条、裸数组、或 `{ recipes: [...] }`（种子产物形状）。 */
function normalizeImportItems(data: RecipeImportRequest): unknown[] {
  if (Array.isArray(data)) return data;
  if ('recipes' in data) return data.recipes;
  return [data];
}

function parseIdParam(raw: unknown): { id: string } {
  const parsed = IdParamSchema.safeParse(raw);
  if (!parsed.success) throw new ValidationError('请求路径不正确');
  return parsed.data;
}
