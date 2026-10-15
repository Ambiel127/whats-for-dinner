import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConsumptionInput } from '../../shared/types';
import { api } from '../lib';

/**
 * 确认扣减。绝不自动重试（App.tsx 全局 mutations.retry: false）：
 * 重试一次扣减就多扣一次。库存、历史、推荐同时失效。
 */
export function useConfirmConsumption() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ConsumptionInput) => api.consumption.confirm(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['consumption'] });
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
}
