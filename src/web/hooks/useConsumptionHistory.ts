import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';

/** 扣减 / 撤销历史，按时间倒序。记录不会因撤销而消失（prd.md）。 */
export function useConsumptionHistory() {
  return useQuery({
    queryKey: ['consumption'],
    queryFn: () => api.consumption.history(),
    staleTime: 0,
    retry: 1,
  });
}
