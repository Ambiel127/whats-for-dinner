import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { IngredientUpdateInput } from '../../shared/types';
import { api } from '../lib';

/**
 * 改名 / 改默认单位。改名不影响已关联库存商品的显示名（靠 ingredientId 引用），
 * 但可能影响后续匹配，所以库存与推荐一并失效。
 */
export function useUpdateIngredient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: IngredientUpdateInput }) =>
      api.ingredients.update(id, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    },
  });
}
