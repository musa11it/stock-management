import { Link, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { useNavAccess } from '@/hooks/useNavAccess';
import { useAuth } from '@/hooks/useAuth';
import { navGroups } from '@/layouts/navConfig';

/** Every screen the user can open, as large touch targets. */
export default function MorePage() {
  const canSee = useNavAccess();
  const { logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="space-y-5">
      <PageHeader title="Menu" />
      {navGroups.map((group) => {
        const items = group.items.filter(canSee);
        if (items.length === 0) return null;
        return (
          <section key={group.title}>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">{group.title}</h2>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {items.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 text-center text-xs font-medium text-slate-700 active:bg-slate-100"
                >
                  <item.icon className="h-5 w-5 text-brand-600" />
                  {item.label}
                </Link>
              ))}
            </div>
          </section>
        );
      })}
      <button
        onClick={() => {
          logout();
          navigate('/login', { replace: true });
        }}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-white text-sm font-medium text-red-600"
      >
        <LogOut className="h-4 w-4" /> Log out
      </button>
    </div>
  );
}
