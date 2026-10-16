import type { FastifyInstance } from 'fastify';
import {
  IdParamSchema,
  InventoryCreateInputSchema,
  InventoryItemSchema,
  InventoryListResponseSchema,
  InventoryUpdateInputSchema,
} from '../../../shared/schemas.js';
import { ValidationError } from '../../http/errors.js';
import * as inventoryService from './service.js';
import type { InventoryDeps } from './service.js';

export function registerInventoryRoutes(app: FastifyInstance, deps: InventoryDeps): void {
  app.get('/api/inventory', () => {
    // 出站响应同样过共享 schema：服务端自己产出的数据不符合契约是 500 级 bug。
    return InventoryListResponseSchema.parse({ items: inventoryService.listInventory(deps) });
  });

  app.post('/api/inventory', (req, reply) => {
    const parsed = InventoryCreateInputSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ValidationError(issue?.message ?? '请检查填写的内容', {
        field: issue?.path.join('.'),
      });
    }

    const item = inventoryService.createInventoryItem(deps, parsed.data);
    req.log.info({ inventoryItemId: item.id, quantity: item.quantity }, 'inventory item created');
    return reply.status(201).send(InventoryItemSchema.parse(item));
  });

  app.patch('/api/inventory/:id', (req) => {
    const { id } = parseIdParam(req.params);
    const parsed = InventoryUpdateInputSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ValidationError(issue?.message ?? '请检查填写的内容', {
        field: issue?.path.join('.'),
      });
    }

    const item = inventoryService.updateInventoryItem(deps, id, parsed.data);
    req.log.info({ inventoryItemId: item.id, quantity: item.quantity }, 'inventory item updated');
    return InventoryItemSchema.parse(item);
  });

  app.delete('/api/inventory/:id', (req, reply) => {
    const { id } = parseIdParam(req.params);
    inventoryService.deleteInventoryItem(deps, id);
    req.log.info({ inventoryItemId: id }, 'inventory item deleted');
    return reply.status(204).send();
  });
}

function parseIdParam(raw: unknown): { id: string } {
  const parsed = IdParamSchema.safeParse(raw);
  if (!parsed.success) throw new ValidationError('请求路径不正确');
  return parsed.data;
}
