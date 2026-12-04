import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';
import { useSession } from './useSession';

/**
 * 推荐结果。query key 里带排序后的食材数组：`['a','b']` 与 `['b','a']`
 * 是同一次逻辑查询，不能拆成两个缓存条目。
 *
 * 手动模式未选食材时不发请求，让页面显示「先选食材」的引导空态。
 */
export function useRecommendations(mode: 'expiring' | 'manual', ingredientIds: string[]) {
  const { status } = useSession();
  return useQuery({
    queryKey: ['recommendations', { mode, ingredientIds: [...ingredientIds].sort() }],
    queryFn: ({ signal }) => api.recipe.recommend({ mode, ingredientIds }, signal),
    staleTime: 0,
    retry: false,
    enabled: status === 'authenticated' && (mode === 'expiring' || ingredientIds.length > 0),
  });
}
