import { NavLink } from 'react-router';
import { ROUTES } from '../routes';

/**
 * 底部导航。四个入口，每个触控目标都 ≥ 44px，
 * 并用 `pb-safe` 让内容避开 iPhone 的 home indicator。
 */
const ITEMS = [
  { to: ROUTES.home, label: '首页' },
  { to: ROUTES.inventory, label: '库存' },
  { to: ROUTES.history, label: '做过' },
  { to: ROUTES.profile, label: '我的' },
] as const;

export function BottomNav() {
  return (
    <nav
      aria-label="主导航"
      className="flex flex-none items-stretch justify-around border-t border-border bg-surface pb-safe"
    >
      {ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === ROUTES.home}
          className={({ isActive }) =>
            `flex min-h-touch min-w-touch flex-1 flex-col items-center justify-center gap-1 py-2 text-[12px] ${
              isActive ? 'font-semibold text-brand' : 'text-ink-faint'
            }`
          }
        >
          <span
            aria-hidden="true"
            className="h-5 w-5 rounded-badge bg-current opacity-20"
          />
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}
