import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';

/**
 * 库存列表。`staleTime: 0` 是刻意的（`design.md` §4.4）：
 * 一个缓存的库存数字会直接产生错误的推荐。
 *
 * 读操作幂等，所以 `retry: 1`；不设 `refetchInterval`。
 */
export function useInventory() {
  return useQuery({
    queryKey: ['inventory'],
    queryFn: () => api.inventory.list(),
    staleTime: 0,
    retry: 1,
  });
}
