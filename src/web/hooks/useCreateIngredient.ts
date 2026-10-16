import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { IngredientCreateInput } from '../../shared/types';
import { api } from '../lib';

/** 新增常用食材。重名时服务端返回 409，界面展示其可读 message。 */
export function useCreateIngredient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: IngredientCreateInput) => api.ingredients.create(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    },
  });
}
