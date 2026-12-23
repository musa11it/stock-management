import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { useIsPlatformAdmin, useSelectedCompanyId } from '@/hooks/useCompanySelection';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { BottomNav } from './BottomNav';

/** Pages a SUPER_ADMIN uses without choosing a company. */
const PLATFORM_PAGES = ['/companies', '/users', '/roles', '/audit-logs', '/settings', '/more'];

export function DashboardLayout() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const isPlatformAdmin = useIsPlatformAdmin();
  const selectedCompany = useSelectedCompanyId();
  // Business data belongs to a company: the admin chooses one before opening those pages.
  const needsCompany = isPlatformAdmin && !selectedCompany && !PLATFORM_PAGES.some((p) => pathname.startsWith(p));

  // Each screen opens at its top, not where the previous one was scrolled to.
  useEffect(() => {
    main.current?.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="flex h-dvh overflow-hidden bg-slate-50">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main ref={main} className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mx-auto max-w-7xl">
            {needsCompany ? (
              <div className="mx-auto mt-10 max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center">
                <Building2 className="mx-auto h-10 w-10 text-brand-600" />
                <h2 className="mt-3 text-lg font-semibold text-slate-900">Choose a company</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Every product, sale and stock record belongs to a company. Pick one at the top of the page, or open it from the Companies list.
                </p>
                <Link to="/companies" className="mt-4 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
                  Go to Companies
                </Link>
              </div>
            ) : (
              <Outlet />
            )}
          </div>
        </main>
        <BottomNav />
      </div>
    </div>
  );
}
