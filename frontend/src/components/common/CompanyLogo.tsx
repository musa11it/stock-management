import type { Company } from '@/types';
import { companyLabel } from '@/lib/companyLabel';

export function CompanyLogo({ company, size = 'h-9 w-9' }: { company: Pick<Company, 'name' | 'email' | 'logo'>; size?: string }) {
  return company.logo ? (
    <img src={company.logo} alt="" className={`${size} shrink-0 rounded-lg border border-slate-200 bg-white object-contain`} />
  ) : (
    <span className={`${size} flex shrink-0 items-center justify-center rounded-lg bg-brand-100 text-sm font-semibold text-brand-700`}>
      {companyLabel(company).slice(0, 1).toUpperCase()}
    </span>
  );
}
