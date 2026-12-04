import { useState, type FormEvent } from 'react';
import { useSession } from '../../hooks/useSession';

/**
 * 登录页。单账号、无注册入口。
 *
 * 四态：本页没有「加载/空」的概念，但必须处理
 * - 空闲（可输入）
 * - 提交中（按钮不可重复点，防重复登录）
 * - 失败（`role="alert"`，说明原因并保留已填内容，不清空输入）
 */
export function LoginScreen() {
  const { login, error, status, retrySession } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await login(username.trim(), password);
    } catch {
      // 错误已由会话层记录并展示，这里只需恢复可交互状态。
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center bg-canvas px-5 pb-safe">
      <h1 className="text-[26px] font-bold text-ink">今晚吃啥</h1>
      <p className="mt-2 text-[14px] text-ink-muted">登录后查看库存与推荐</p>

      <form
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        className="mt-6 flex flex-col gap-4"
      >
        <div className="flex flex-col gap-[6px]">
          <label htmlFor="username" className="text-[12px] text-ink-muted">
            用户名
          </label>
          <input
            id="username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
        </div>

        <div className="flex flex-col gap-[6px]">
          <label htmlFor="password" className="text-[12px] text-ink-muted">
            密码
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-touch-lg rounded-control border border-border-strong bg-surface px-3 text-[15px] text-ink"
          />
        </div>

        {error ? (
          <p role="alert" className="text-[14px] text-miss">
            {error}
          </p>
        ) : null}
        {status === 'error' ? (
          <button
            type="button"
            onClick={() => void retrySession()}
            className="h-touch rounded-control border border-border-strong bg-surface text-[14px] text-ink"
          >
            重试检查登录状态
          </button>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="h-touch-lg rounded-control bg-brand text-[16px] font-semibold text-ink-inverse disabled:opacity-60"
        >
          {busy ? '登录中…' : '登录'}
        </button>
      </form>
    </main>
  );
}
