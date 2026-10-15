import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib';

/** 撤销扣减：加回数量并新增撤销记录，原记录保留。 */
export function useUndoConsumption() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (eventId: string) => api.consumption.undo(eventId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['consumption'] });
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
}
