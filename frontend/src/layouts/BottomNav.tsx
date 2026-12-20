import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { useNavAccess } from '@/hooks/useNavAccess';
import { bottomTabs } from './navConfig';

export function BottomNav() {
  const canSee = useNavAccess();
  const allowed = bottomTabs.filter(canSee);
  // At most five tabs; "More" is always the last one.
  const tabs = [...allowed.slice(0, -1).slice(0, 4), allowed[allowed.length - 1]];

  return (
    <nav className="safe-bottom flex shrink-0 border-t border-slate-200 bg-white lg:hidden">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          className={({ isActive }) =>
            cn('flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', isActive ? 'text-brand-600' : 'text-slate-500')
          }
        >
          <tab.icon className="h-5 w-5" />
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
