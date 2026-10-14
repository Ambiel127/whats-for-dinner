import { buildApp } from './app.js';
import { checkNewestBackup, runBackup } from './modules/backup/service.js';
import { startBackupScheduler } from './modules/backup/scheduler.js';
import { loadEnv } from './env.js';

/**
 * 进程入口：唯一的职责是校验环境、启动、并在退出时优雅关闭。
 * 任何配置错误都在这里 fail-fast，不允许带着半配置运行。
 */

async function main(): Promise<void> {
  let env;
  try {
    env = loadEnv();
  } catch (err) {
    // 此时还没有 logger，用 stderr 直接输出，然后退出。
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
    return;
  }

  const { app, db } = await buildApp({ env });

  // 启动自检：最新的备份必须能打开且完整性通过，否则本次上线的回退保障不成立。
  const newest = checkNewestBackup(env.BACKUP_DIR);
  if (newest === null) {
    // 全新部署时不能等到明天 BACKUP_AT 才有第一份备份，否则这段时间没有任何回退点。
    app.log.warn({ backupDir: env.BACKUP_DIR }, 'no backup found yet; writing initial backup');
    try {
      await runBackup({
        db,
        backupDir: env.BACKUP_DIR,
        keep: env.BACKUP_KEEP,
        now: () => new Date(),
        log: app.log,
      });
    } catch (err) {
      // 备份失败不应阻止服务启动；调度器会在下一个计划时刻重试。
      app.log.error({ err }, 'initial backup failed');
    }
  } else if (newest.ok) {
    app.log.info({ backupFile: newest.file, detail: newest.detail }, 'newest backup verified');
  } else {
    app.log.error(
      { backupFile: newest.file, detail: newest.detail },
      'newest backup failed integrity check',
    );
  }

  const scheduler = startBackupScheduler({
    db,
    backupDir: env.BACKUP_DIR,
    keep: env.BACKUP_KEEP,
    now: () => new Date(),
    at: env.BACKUP_AT,
    log: app.log,
  });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'shutting down');
    scheduler.stop();
    await app.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: env.PORT, host: env.HOST });
}

await main();
