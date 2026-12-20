import { NavLink } from 'react-router-dom';
import { Boxes } from 'lucide-react';
import { cn } from '@/lib/cn';
import { APP_NAME } from '@/config/app';
import { useNavAccess } from '@/hooks/useNavAccess';
import { navGroups } from './navConfig';

export function Sidebar() {
  const canSee = useNavAccess();

  return (
    <aside className="hidden w-64 shrink-0 flex-col bg-slate-900 text-slate-300 lg:flex">
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-slate-800 px-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
          <Boxes className="h-5 w-5" />
        </div>
        <span className="truncate text-sm font-semibold text-white">{APP_NAME}</span>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => {
          const items = group.items.filter(canSee);
          if (items.length === 0) return null;
          return (
            <div key={group.title}>
              <p className="px-3 text-xs font-semibold uppercase tracking-wider text-slate-500">{group.title}</p>
              <div className="mt-1.5 space-y-0.5">
                {items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                        isActive ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white',
                      )
                    }
                  >
                    <item.icon className="h-5 w-5 shrink-0" />
                    {item.label}
                  </NavLink>
                ))}
              </div>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
