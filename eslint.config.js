import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

/**
 * 扁平配置，零警告容忍（`npm run lint` 必须干净）。
 *
 * 关于 TypeScript 版本：项目同时装了两份 TypeScript，这是微软官方文档给出的
 * 「TS 6 / TS 7 并行」方案（见 README 的「TypeScript 并行安装」一节）：
 * - `typescript` 别名指向 `@typescript/typescript6`，供 `typescript-eslint`
 *   的 peer 依赖使用（它尚不支持 TS 7 的编译器 API）；
 * - `@typescript/native` 别名指向真正的 `typescript@7.0.2`，提供 `tsc`。
 *
 * 不启用 `stylisticTypeChecked`：它的 `consistent-type-definitions` 默认要求
 * interface，与本项目 spec 的约定相反，这里显式反转为要求 `type`。
 */
export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'dev-dist/**',
      'node_modules/**',
      'coverage/**',
      '.trellis/**',
      '.agents/**',
      '.pi/**',
      'data/**',
      'backups/**',
      // 手写的 .mjs 类型声明：不在任何 tsconfig 项目内，由 scripts/*.mjs 的
      // 测试消费。声明文件不参与 lint（与 tsconfig 的 exclude 保持一致）。
      'scripts/**/*.d.mts',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        // `tsconfig.json` 是 solution 文件，引用 server / web 两个子项目；
        // projectService 会按文件路径归位，类型感知规则因此可用。
        projectService: {
          allowDefaultProject: ['*.config.ts', 'eslint.config.js', 'scripts/*.mjs'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // spec 明令禁止或要求的写法（`quality-guidelines.md`）。
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      // 不启用 consistent-type-definitions：Fastify 的模块增强与 Vite 的
      // `ImportMetaEnv` 都**必须**用 interface（声明合并），而 DTO 契约用的是
      // `z.infer` 派生类型，本就没有重复声明的空间。
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // mock 与 stub 的接口方法必须是 async 以匹配签名，但内部没有 await。
      '@typescript-eslint/require-await': 'off',
      'no-console': ['error', { allow: ['error', 'warn'] }],
      eqeqeq: ['error', 'always'],
      'object-shorthand': ['error', 'always'],
      'prefer-template': 'error',
    },
  },

  {
    files: ['eslint.config.js', 'vite.config.ts', 'vitest.config.ts', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
    rules: {
      'no-console': 'off',
      // 这些文件直接消费未带类型的第三方配置对象。
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      // 纯 Node ESM 脚本不在 tsconfig 项目内（projectService 无法解析其类型），
      // 类型感知的 unsafe-* 规则在此必然误报，故整组关闭。
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
    },
  },

  {
    files: ['src/server/**/*.ts'],
    languageOptions: { globals: globals.node },
  },

  {
    files: ['src/web/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: {
      ...reactHooks.configs.flat['recommended-latest'].plugins,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.flat['recommended-latest'].rules,
      // 屏幕与外壳组件同文件导出常量（ROUTES 等）是有意的。
      'react-refresh/only-export-components': 'off',
    },
  },

  {
    files: ['src/**/*.test.{ts,tsx}', 'src/server/testing/**/*.ts', 'src/web/test-utils.tsx'],
    rules: {
      // 测试夹具会与未类型化的 HTTP 头、mock 对象打交道。
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
    },
  },

  prettier,
);
