import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';

/** 单条菜谱（含完整步骤）。菜谱正文不缓存（design.md §4.4）。 */
export function useRecipeDetail(id: string) {
  return useQuery({
    queryKey: ['recipes', id],
    queryFn: () => api.recipe.get(id),
    staleTime: 0,
    retry: 1,
  });
}
