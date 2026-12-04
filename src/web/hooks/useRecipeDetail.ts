import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';
import { useSession } from './useSession';

/** 单条菜谱（含完整步骤）。菜谱正文不缓存（design.md §4.4）。 */
export function useRecipeDetail(id: string) {
  const { status } = useSession();
  return useQuery({
    queryKey: ['recipes', id],
    queryFn: ({ signal }) => api.recipe.get(id, signal),
    enabled: status === 'authenticated',
    staleTime: 0,
    retry: false,
  });
}
