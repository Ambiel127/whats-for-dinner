import type { FastifyInstance } from 'fastify';
import { RecommendQuerySchema, RecommendResponseSchema } from '../../../shared/schemas.js';
import { ValidationError } from '../../http/errors.js';
import * as recommendService from './service.js';
import type { RecommendDeps } from './service.js';

/**
 * 推荐的 HTTP 表面：方法、路径、解析、委派。不写业务规则。
 *
 * `ingredientIds` 在 URL 里是重复参数（`?ingredientIds=a&ingredientIds=b`），
 * 归一化在 `RecommendQuerySchema` 里完成。鉴权由 `http/auth-plugin.ts` 统一施加。
 */
export function registerRecommendRoutes(app: FastifyInstance, deps: RecommendDeps): void {
  app.get('/api/recommend', (req) => {
    const parsed = RecommendQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ValidationError(issue?.message ?? '推荐参数不正确', {
        field: issue?.path.join('.'),
      });
    }

    const response = recommendService.recommend(deps, parsed.data);
    req.log.info(
      { mode: parsed.data.mode, results: response.results.length, partial: response.partial },
      'recommendations computed',
    );
    return RecommendResponseSchema.parse(response);
  });
}
