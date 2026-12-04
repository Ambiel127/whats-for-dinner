import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';
import { useSession } from './useSession';

/**
 * 库存列表。`staleTime: 0` 是刻意的（`design.md` §4.4）：
 * 一个缓存的库存数字会直接产生错误的推荐。
 *
 * 读取失败由用户显式重试，避免后台恢复暂停的请求；不设 `refetchInterval`。
 */
export function useInventory() {
  const { status } = useSession();
  return useQuery({
    queryKey: ['inventory'],
    queryFn: ({ signal }) => api.inventory.list(signal),
    enabled: status === 'authenticated',
    staleTime: 0,
    retry: false,
  });
}
