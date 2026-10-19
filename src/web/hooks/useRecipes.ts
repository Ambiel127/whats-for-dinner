import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';

/**
 * 全部菜谱。用于「菜谱管理」页的条数概览。
 *
 * key 是 `['recipes']`，`useRecipeDetail` 是 `['recipes', id]`——前缀匹配让
 * 一次 `invalidateQueries({ queryKey: ['recipes'] })` 同时刷新两者。
 */
export function useRecipes() {
  return useQuery({
    queryKey: ['recipes'],
    queryFn: () => api.recipe.list(),
    staleTime: 0,
    retry: 1,
  });
}
