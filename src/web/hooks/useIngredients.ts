import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';
import { useSession } from './useSession';

/** 规范化食材目录（含库存外食材），推荐页手动多选与录入单位建议用。 */
export function useIngredients() {
  const { status } = useSession();
  return useQuery({
    queryKey: ['ingredients'],
    queryFn: ({ signal }) => api.ingredients.list(signal),
    enabled: status === 'authenticated',
    staleTime: 0,
    retry: false,
  });
}
