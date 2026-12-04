import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';
import { useSession } from './useSession';

/**
 * 全部菜谱。用于「菜谱管理」页的条数概览。
 *
 * key 是 `['recipes']`，`useRecipeDetail` 是 `['recipes', id]`——前缀匹配让
 * 一次 `invalidateQueries({ queryKey: ['recipes'] })` 同时刷新两者。
 */
export function useRecipes() {
  const { status } = useSession();
  return useQuery({
    queryKey: ['recipes'],
    queryFn: ({ signal }) => api.recipe.list(signal),
    enabled: status === 'authenticated',
    staleTime: 0,
    retry: false,
  });
}
