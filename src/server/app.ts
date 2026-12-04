import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';
import { HealthResponseSchema } from '../shared/schemas.js';
import { openDatabase, databasePath, type Db } from './db/connection.js';
import { getMigrationVersion, migrate } from './db/migrate.js';
import { createAuthPlugin } from './http/auth-plugin.js';
import { NotFoundError } from './http/errors.js';
import { errorHandler } from './http/error-handler.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerConsumptionRoutes } from './modules/consumption/routes.js';
import { registerIngredientRoutes } from './modules/ingredients/routes.js';
import { registerInventoryRoutes } from './modules/inventory/routes.js';
import { registerRecipeRoutes } from './modules/recipes/routes.js';
import { loadSeedRecipes } from './modules/recipes/seed.js';
import { seedRecipesIfEmpty } from './modules/recipes/service.js';
import { createLocalRecipeSource } from './modules/recipes/sources/local.js';
import { registerRecommendRoutes } from './modules/recommend/routes.js';
import { registerStatic } from './static.js';
import { isProduction, type Env } from './env.js';

/**
 * 构建 Fastify 实例。不监听端口，因此集成测试可以用 `app.inject()`
 * 走完整的路由、鉴权、解析与错误处理链路，而无需绑端口。
 *
 * 依赖（时钟、ID 生成、菜谱来源）显式注入，测试可以固定它们。
 */

export type BuildOptions = {
  env: Env;
  /** 覆盖数据库文件路径（测试用临时目录）；默认 `DATA_DIR/app.db`。 */
  dbFile?: string;
  now?: () => Date;
  newId?: () => string;
};

export type BuiltApp = {
  app: FastifyInstance;
  db: Db;
  /** 打开数据库后实际应用的迁移版本。 */
  migrationVersion: number;
};

export async function buildApp(options: BuildOptions): Promise<BuiltApp> {
  const { env } = options;
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? (() => randomUUID());

  const prod = isProduction(env);

  const app = Fastify({
    logger: buildLoggerOptions(env),
    trustProxy: true,
    // 唯一的 id 来源；日志与错误信封都用它关联。
    genReqId: () => randomUUID(),
  });

  const db = openDatabase(options.dbFile ?? databasePath(env.DATA_DIR));
  const appliedVersions = migrate(db);
  const migrationVersion = getMigrationVersion(db);

  // 前端与前端同源：开发环境由 Vite 代理 `/api`，生产环境由本进程托管产物。
  await app.register(cookie);
  await app.register(helmet, {
    // PWA 需要：不用 CDN、资源同源；CSP 交由反向代理与后续里程碑细化。
    contentSecurityPolicy: prod ? undefined : false,
    crossOriginEmbedderPolicy: false,
    // 不允许被嵌入 iframe，避免点击劫持。应用层是唯一设置点，
    // Caddy 不再重复设置同名头（避免两个冲突值）。
    frameguard: { action: 'deny' },
  });

  const authDeps = {
    db,
    env,
    now,
    newId,
  };

  const authTtlSeconds = env.SESSION_TTL_DAYS * 24 * 60 * 60;

  app.setErrorHandler(errorHandler);

  // 直接挂在根实例上。用 `app.register(...)` 会把 preHandler 钩子限制在该
  // 插件的封装上下文里，对之后注册在根上的路由不生效。
  createAuthPlugin(authDeps, { secureCookie: prod, ttlSeconds: authTtlSeconds })(app);
  registerAuthRoutes(app, {
    deps: authDeps,
    secureCookie: prod,
    ttlSeconds: authTtlSeconds,
  });

  registerInventoryRoutes(app, { db, now, newId });
  registerIngredientRoutes(app, { db, now, newId });
  registerConsumptionRoutes(app, { db, now, newId });

  // 菜谱与推荐共用同一组依赖；`RecipeSource` 是菜谱内容的边界（`design.md` §3）。
  const recipeDeps = { db, now, newId };
  const recipeSource = createLocalRecipeSource(recipeDeps);
  registerRecipeRoutes(app, { ...recipeDeps, source: recipeSource });
  registerRecommendRoutes(app, recipeDeps);

  // 种子内容（HowToCook，The Unlicense）只在空库时导入一次；已有菜谱则不动。
  // 文件缺失时 `loadSeedRecipes` 返回空数组：产品仍可运行（手动新增 + JSON 导入），
  // 只是推荐覆盖面为零——明确记录，不静默降级。
  const seedItems = loadSeedRecipes();
  const seeded = seedRecipesIfEmpty(recipeDeps, seedItems);
  if (seeded > 0) {
    app.log.info({ seeded }, 'seeded built-in recipes');
  } else if (seedItems.length === 0) {
    app.log.warn('built-in recipe seed file is missing or empty; recommendations will be empty');
  }

  app.get('/api/health', () => {
    return HealthResponseSchema.parse({
      status: 'ok',
      migrationVersion,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // API catch-all 参与匹配路由鉴权，编码路径也不能落到 SPA。
  app.all('/api', () => { throw new NotFoundError('route'); });
  app.all('/api/*', () => { throw new NotFoundError('route'); });

  const webDistDir = env.WEB_DIST_DIR ?? (prod ? resolve('dist/web') : null);
  // `@fastify/static` 要求绝对路径；环境变量里给相对路径是常见错误。
  await registerStatic(app, webDistDir === null ? null : resolve(webDistDir));

  app.log.info(
    {
      migrationVersion,
      appliedMigrations: appliedVersions,
      dataDir: env.DATA_DIR,
      backupDir: env.BACKUP_DIR,
      backupKeep: env.BACKUP_KEEP,
      sessionTtlDays: env.SESSION_TTL_DAYS,
      nodeEnv: env.NODE_ENV,
    },
    'app built',
  );

  app.addHook('onClose', async () => {
    db.close();
  });

  return { app, db, migrationVersion };
}

function buildLoggerOptions(env: Env): FastifyServerOptions['logger'] {
  const redact = {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      'res.headers["set-cookie"]',
    ],
    remove: true,
  };

  if (env.NODE_ENV === 'development') {
    return {
      level: env.LOG_LEVEL,
      redact,
      transport: {
        target: 'pino-pretty',
        options: { translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' },
      },
    };
  }
  return { level: env.LOG_LEVEL, redact };
}
