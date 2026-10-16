import type { FastifyInstance } from 'fastify';
import {
  IdParamSchema,
  IngredientCreateInputSchema,
  IngredientSchema,
  IngredientUpdateInputSchema,
} from '../../../shared/schemas.js';
import { ValidationError } from '../../http/errors.js';
import * as ingredientsService from './service.js';
import type { IngredientDeps } from './service.js';

/**
 * 常用食材的 HTTP 表面：方法、路径、解析、委派。不写业务规则。
 *
 * 鉴权由 `http/auth-plugin.ts` 统一施加：`/api/ingredients` 不在公共路径集合里，
 * 因此无有效会话即 401。
 */
export function registerIngredientRoutes(app: FastifyInstance, deps: IngredientDeps): void {
  // 返回裸数组（不是 `{ items }`）：前端 `http.ts` 的 `ingredients.list()`
  // 已经按裸数组解析，这是既有的跨层契约，不要为了一致性去改它。
  app.get('/api/ingredients', () => {
    return IngredientSchema.array().parse(ingredientsService.listIngredients(deps));
  });

  app.post('/api/ingredients', (req, reply) => {
    const parsed = IngredientCreateInputSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ValidationError(issue?.message ?? '请检查填写的内容', {
        field: issue?.path.join('.'),
      });
    }

    const ingredient = ingredientsService.createIngredient(deps, parsed.data);
    req.log.info({ ingredientId: ingredient.id }, 'ingredient created');
    return reply.status(201).send(IngredientSchema.parse(ingredient));
  });

  app.patch('/api/ingredients/:id', (req) => {
    const params = parseIdParam(req.params);
    const parsed = IngredientUpdateInputSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ValidationError(issue?.message ?? '请检查填写的内容', {
        field: issue?.path.join('.'),
      });
    }

    const ingredient = ingredientsService.updateIngredient(deps, params.id, parsed.data);
    req.log.info({ ingredientId: ingredient.id }, 'ingredient updated');
    return IngredientSchema.parse(ingredient);
  });

  app.delete('/api/ingredients/:id', (req, reply) => {
    const params = parseIdParam(req.params);
    ingredientsService.deleteIngredient(deps, params.id);
    req.log.info({ ingredientId: params.id }, 'ingredient deleted');
    return reply.status(204).send();
  });
}

function parseIdParam(raw: unknown): { id: string } {
  const parsed = IdParamSchema.safeParse(raw);
  if (!parsed.success) throw new ValidationError('请求路径不正确');
  return parsed.data;
}
