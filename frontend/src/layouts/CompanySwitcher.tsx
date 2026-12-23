import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { companyService } from '@/services/company.service';
import { companySelection } from '@/lib/companySelection';
import { companyLabel } from '@/lib/companyLabel';
import { CompanyLogo } from '@/components/common/CompanyLogo';
import { useAuth } from '@/hooks/useAuth';
import { useIsPlatformAdmin, useSelectedCompanyId } from '@/hooks/useCompanySelection';
import { setActiveCurrency } from '@/lib/format';

/**
 * SUPER_ADMIN: choose the company to work in (or none, to manage companies).
 * A company's own users: shows their company's name and logo.
 */
export function CompanySwitcher() {
  const { user } = useAuth();
  const isPlatformAdmin = useIsPlatformAdmin();
  const selected = useSelectedCompanyId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: companies } = useQuery({ queryKey: ['companies'], queryFn: () => companyService.list(), enabled: isPlatformAdmin });

  // Amounts show in the currency of the company being worked in (set during render, so the page
  // rendered below already uses it).
  setActiveCurrency(isPlatformAdmin ? companies?.find((c) => c.id === selected)?.currency : user?.company?.currency);

  if (!isPlatformAdmin) {
    if (!user?.company) return null;
    return (
      <div className="flex min-w-0 items-center gap-2">
        <CompanyLogo company={user.company} size="h-8 w-8" />
        <span className="hidden truncate text-sm font-semibold text-slate-800 sm:block">{companyLabel(user.company)}</span>
      </div>
    );
  }

  const choose = (id: string) => {
    companySelection.set(id || null);
    // Data on screen belonged to the previous company.
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'companies' });
    navigate(id ? '/dashboard' : '/companies');
  };

  return (
    <label className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
      <Building2 className="h-4 w-4 shrink-0 text-slate-500" />
      <span className="sr-only">Company</span>
      <select
        value={selected ?? ''}
        onChange={(e) => choose(e.target.value)}
        className="min-w-0 max-w-[11rem] truncate border-0 bg-transparent py-1 pl-0 pr-7 text-sm font-medium text-slate-800 focus:ring-0 sm:max-w-xs"
      >
        <option value="">All companies (admin)</option>
        {companies?.map((c) => (
          <option key={c.id} value={c.id}>
            {companyLabel(c)}
            {c.status === 'SUSPENDED' ? ' (suspended)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
