import { z } from 'zod';

/**
 * 环境变量是唯一允许读取 `process.env` 的地方；读取后在启动时校验并冻结。
 * 校验失败即进程退出（fail-fast），不允许带着半配置启动。
 */

/** `.env.example` 中随仓库发布的已知占位密码，生产环境必须拒绝。 */
const PLACEHOLDER_PASSWORDS = new Set(['change-me-before-deploy']);

const EnvSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().min(1).default('0.0.0.0'),
    DATA_DIR: z.string().min(1).default('./data'),
    BACKUP_DIR: z.string().min(1).default('./backups'),
    APP_USERNAME: z
      .string()
      .min(1, { error: 'APP_USERNAME 不能为空' })
      .default('admin'),
    APP_PASSWORD: z
      .string()
      .min(1, { error: 'APP_PASSWORD 不能为空' }),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(7),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    /** 未设置时：生产环境默认托管内置的 `dist/web`，开发环境不托管静态资源。 */
    WEB_DIST_DIR: z.string().min(1).optional(),
    /** 备份保留份数，PRD 要求 3。 */
    BACKUP_KEEP: z.coerce.number().int().min(1).max(30).default(3),
    /** 每日备份的计划时刻（本地时间 HH:MM）。 */
    BACKUP_AT: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'BACKUP_AT 必须是 HH:MM' })
      .default('04:30'),
  })
  .superRefine((env, ctx) => {
    // `.env.example` 里的占位密码能通过 `min(1)`，但绝不能带上生产环境：
    // 那等于一个公开已知的密码。
    if (env.NODE_ENV === 'production' && PLACEHOLDER_PASSWORDS.has(env.APP_PASSWORD)) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_PASSWORD'],
        message: 'APP_PASSWORD 仍是示例占位值，请在 .env 中改成随机强密码后再部署',
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/** 供测试注入最小环境，避免测试触碰真实卷。 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`环境变量校验失败：\n${lines}`);
  }
  return parsed.data;
}

export function isProduction(env: Env): boolean {
  return env.NODE_ENV === 'production';
}
