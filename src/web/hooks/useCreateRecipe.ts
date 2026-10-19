import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib';
import type { RecipeImportInput } from '../../shared/types';

/**
 * 应用内手动新增一条菜谱。
 *
 * 新增菜谱会改变推荐结果，因此失效 `recipes` 与 `recommendations` 两组 key。
 * 变更绝不自动重试（`createQueryClient` 的 `mutations.retry: false`）。
 */
export function useCreateRecipe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecipeImportInput) => api.recipe.create(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['recipes'] });
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
}
