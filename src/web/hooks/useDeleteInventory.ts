import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib';

/**
 * 删除误录商品。有扣减/撤销历史时服务端返回 409，界面展示其可读 message。
 * 绝不自动重试。
 */
export function useDeleteInventory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.inventory.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
}
