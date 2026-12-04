import { useQuery } from '@tanstack/react-query';
import { api } from '../lib';
import { useSession } from './useSession';

/** 扣减 / 撤销历史，按时间倒序。记录不会因撤销而消失（prd.md）。 */
export function useConsumptionHistory() {
  const { status } = useSession();
  return useQuery({
    queryKey: ['consumption'],
    queryFn: ({ signal }) => api.consumption.history(signal),
    enabled: status === 'authenticated',
    staleTime: 0,
    retry: false,
  });
}
