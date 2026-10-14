import { runBackup, type BackupDeps } from './service.js';

/**
 * 每日备份调度。用单个 `setTimeout` 链计算到下一次计划时刻的毫秒数，
 * 而不是周期性轮询——间隔天然是「下一次计划时刻」，不会因为定时器漂移累积。
 *
 * 注意：这是服务端自身的计划任务，与「前端不得轮询以延长会话」无关。
 */

export type SchedulerDeps = BackupDeps & {
  /** 本地时间 `HH:MM`。 */
  at: string;
};

/** 返回从 `from` 到下一个本地 `HH:MM` 的毫秒数；恰好等于当前分钟时取明天。 */
export function msUntilNext(at: string, from: Date): number {
  const [hourText, minuteText] = at.split(':');
  const hour = Number.parseInt(hourText ?? '0', 10);
  const minute = Number.parseInt(minuteText ?? '0', 10);

  const next = new Date(from);
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - from.getTime();
}

export function startBackupScheduler(deps: SchedulerDeps): { stop: () => void } {
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;

  const schedule = (): void => {
    if (stopped) return;
    const delay = msUntilNext(deps.at, deps.now());
    timer = setTimeout(() => {
      void runBackup(deps)
        .catch((err: unknown) => {
          // runBackup 已记录失败细节；这里只保证调度链不断。
          deps.log.error({ err }, 'scheduled backup failed');
        })
        .finally(schedule);
    }, delay);
    // 让进程可以正常退出，而不是被定时器吊住。
    timer.unref();
  };

  schedule();
  deps.log.info({ at: deps.at, keep: deps.keep }, 'backup scheduler started');

  return {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
