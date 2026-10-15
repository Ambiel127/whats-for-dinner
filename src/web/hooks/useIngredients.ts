import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';

/** 规范化食材目录（含库存外食材），推荐页手动多选与录入单位建议用。 */
export function useIngredients() {
  return useQuery({
    queryKey: ['ingredients'],
    queryFn: () => api.ingredients.list(),
    staleTime: 0,
    retry: 1,
  });
}
