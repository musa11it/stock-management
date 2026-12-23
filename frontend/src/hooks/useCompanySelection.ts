import { useSyncExternalStore } from 'react';
import { companySelection } from '@/lib/companySelection';
import { useAuth } from './useAuth';

/** True for an account that belongs to no company (SUPER_ADMIN) and so chooses which one to work in. */
export function useIsPlatformAdmin(): boolean {
  const { user } = useAuth();
  return !!user && user.role.name === 'SUPER_ADMIN' && !user.companyId;
}

export function useSelectedCompanyId(): string | null {
  return useSyncExternalStore(companySelection.subscribe, companySelection.get, () => null);
}
