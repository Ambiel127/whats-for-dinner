import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib';

/**
 * 删除常用食材。已关联库存商品的 `ingredientId` 会被置空，库存本身保留。
 */
export function useDeleteIngredient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.ingredients.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    },
  });
}
