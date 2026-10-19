import type { RecipeImportIngredient } from '../../shared/types';

/**
 * 表单文本 → 导入结构（纯函数，无 I/O，可单测）。
 *
 * 原料行格式：`名称 数量 单位`，数量与单位可省。**解析不出的行整行当作名称**
 * ——不丢用户输入，也不猜。数量与单位在 prd.md 里只是「参考值」（不同单位
 * 不自动换算），写错不影响扣减，所以这里宁可宽松。
 */
export function parseIngredientLines(text: string): RecipeImportIngredient[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .flatMap((line): RecipeImportIngredient[] => {
      const [name, ...rest] = line.split(/\s+/);
      if (name === undefined || name === '') return [];

      const quantity = rest[0] === undefined ? Number.NaN : Number(rest[0]);
      if (!Number.isFinite(quantity)) {
        // 没有数量：整行是名称（可能是「食用油 适量」这类描述）。
        return [{ name: line, rawText: line }];
      }

      const unit = rest.slice(1).join(' ').trim();
      return [
        {
          name,
          rawText: line,
          sourceQuantity: quantity,
          sourceUnit: unit === '' ? null : unit,
        },
      ];
    });
}

/** 步骤文本 → 步骤数组：一行一步，空行忽略。 */
export function parseStepLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}
