import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib';
import type { RecipeImportRequest } from '../../shared/types';

/**
 * JSON 导入菜谱。接受单条、裸数组、或 `{ recipes: [...] }`。
 *
 * 部分失败不是错误：服务端逐条校验并返回 `failures`，屏幕据此展示摘要。
 * 只有整批请求失败（网络、鉴权、请求体不是合法 JSON）才走 `isError`。
 */
export function useImportRecipes() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecipeImportRequest) => api.recipe.import(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['recipes'] });
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
    },
  });
}
