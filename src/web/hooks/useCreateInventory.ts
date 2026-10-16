import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib';

/** 新增库存。成功后库存与推荐都变了——推荐只读当前库存。
 * 服务端可能按商品名自动新建一条常用食材，所以食材目录也要失效。 */
export function useCreateInventory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof api.inventory.create>[0]) => api.inventory.create(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
}
