import { Link } from 'react-router';
import { useSession } from '../../hooks/useSession';
import { useRecipes } from '../../hooks/useRecipes';
import { AppShell } from '../../components/AppShell';
import { ROUTES } from '../../routes';

/**
 * 「我的」：账号信息与会话管理的唯一入口。
 *
 * 退出登录是低频操作，不该占据首页头部的黄金位置；账号相关内容
 * （用户名、会话到期时间）集中在这里。菜谱管理（导入 + 手动新增）
 * 也落在这一页。
 */
export function ProfileScreen() {
  const { username, logout } = useSession();
  const recipes = useRecipes();

  return (
    <AppShell title="我的">
      {/* 账号信息卡 */}
      <section className="rounded-card border border-border bg-surface p-4">
        <div className="flex items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-12 w-12 flex-none items-center justify-center rounded-full bg-brand-soft text-[20px] font-bold text-brand"
          >
            {(username ?? '？').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[16px] font-semibold text-ink">{username ?? '未登录'}</p>
            <p className="mt-0.5 text-[12px] text-ink-muted">单账号登录 · 无注册</p>
          </div>
        </div>
      </section>

      {/* 会话说明 */}
      <section className="mt-3 rounded-card border border-border bg-surface p-4">
        <h2 className="text-[14px] font-semibold text-ink">登录状态</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
          登录会话在持续使用时自动续期；连续 7 天不使用后需要重新登录。
        </p>
      </section>

      {/* 常用食材 / 单位管理：录入库存时自动生成，这里只做事后维护 */}
      <Link
        to={ROUTES.ingredients}
        className="mt-3 flex min-h-touch items-center justify-between gap-3 rounded-card border border-border bg-surface p-4"
      >
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-ink">常用食材与单位</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
            录入库存时自动生成，可改名、改默认单位
          </p>
        </div>
        <span aria-hidden="true" className="flex-none text-[20px] text-ink-faint">
          ›
        </span>
      </Link>

      {/* 菜谱管理：不做内容管理后台，只做导入 + 手动新增（design.md §2.2） */}
      <section className="mt-3 rounded-card border border-border bg-surface p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-ink">菜谱管理</h2>
          <span className="text-[12px] text-ink-muted">
            {recipes.isSuccess ? `共 ${String(recipes.data.length)} 道` : ''}
          </span>
        </div>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
          内置菜谱随应用发布；也可以自己新增，或从 JSON 导入。
        </p>
        <div className="mt-3 flex gap-3">
          <Link
            to={ROUTES.recipeNew}
            className="flex h-touch-lg flex-1 items-center justify-center rounded-control bg-brand text-[15px] font-semibold text-ink-inverse"
          >
            新增菜谱
          </Link>
          <Link
            to={ROUTES.recipeImport}
            className="flex h-touch-lg flex-1 items-center justify-center rounded-control border border-border-strong bg-surface text-[15px] font-semibold text-ink"
          >
            导入 JSON
          </Link>
        </div>
      </section>

      {/* 退出：底部大按钮，单手可达；登录可恢复，无需二次确认 */}
      <div className="mt-6">
        <button
          type="button"
          onClick={() => void logout()}
          className="h-touch-lg w-full rounded-control border border-border-strong bg-surface text-[15px] font-semibold text-ink"
        >
          退出登录
        </button>
      </div>
    </AppShell>
  );
}
