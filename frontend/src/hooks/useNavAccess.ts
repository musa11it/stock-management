import { useAuth } from '@/hooks/useAuth';
import type { NavItem } from '@/layouts/navConfig';

export function useNavAccess() {
  const { hasPermission, hasRole } = useAuth();
  return (item: NavItem) => (!item.permission || hasPermission(item.permission)) && (!item.roles || hasRole(...item.roles));
}
