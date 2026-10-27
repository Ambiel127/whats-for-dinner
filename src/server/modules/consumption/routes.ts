import type { FastifyInstance } from 'fastify';
import {
  ConsumptionEventSchema,
  ConsumptionHistoryResponseSchema,
  ConsumptionInputSchema,
  IdParamSchema,
} from '../../../shared/schemas.js';
import { ValidationError } from '../../http/errors.js';
import * as consumptionService from './service.js';
import type { ConsumptionDeps } from './service.js';

/**
 * 扣减/撤销的 HTTP 表面：方法、路径、解析、委派。不写业务规则。
 * 鉴权由 `http/auth-plugin.ts` 统一施加（401 已有）。
 */
export function registerConsumptionRoutes(app: FastifyInstance, deps: ConsumptionDeps): void {
  app.post('/api/consumption', (req, reply) => {
    const parsed = ConsumptionInputSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ValidationError(issue?.message ?? '请检查填写的内容', {
        field: issue?.path.join('.'),
      });
    }

    const event = consumptionService.confirmConsumption(deps, parsed.data);
    req.log.info(
      { eventId: event.id, items: event.items.length, recipeId: event.recipeId },
      'consumption confirmed',
    );
    return reply.status(201).send(ConsumptionEventSchema.parse(event));
  });

  app.post('/api/consumption/:id/undo', (req, reply) => {
    const { id } = parseEventIdParam(req.params);
    const event = consumptionService.undoConsumption(deps, id);
    req.log.info({ eventId: id, undoEventId: event.id }, 'consumption undone');
    return reply.status(201).send(ConsumptionEventSchema.parse(event));
  });

  app.get('/api/consumption/history', (req) => {
    const events = consumptionService.listConsumptionHistory(deps);
    req.log.info({ events: events.length }, 'consumption history listed');
    return ConsumptionHistoryResponseSchema.parse({ events });
  });
}

function parseEventIdParam(raw: unknown): { id: string } {
  const parsed = IdParamSchema.safeParse(raw);
  if (!parsed.success) throw new ValidationError('请求路径不正确');
  return parsed.data;
}
