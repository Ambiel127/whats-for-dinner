import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InventoryUpdateInput } from '../../shared/types';
import { api } from '../lib';

/**
 * 手动更正库存。纯覆盖当前值，不产生事件；库存变了推荐也就变了。
 * 绝不自动重试（App.tsx 全局 `mutations.retry: false`）。
 */
export function useUpdateInventory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: InventoryUpdateInput }) =>
      api.inventory.update(id, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
}
