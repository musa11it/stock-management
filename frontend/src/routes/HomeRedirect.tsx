import { Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { PageSpinner } from '@/components/ui/Spinner';
import { getDefaultRoute } from '@/lib/defaultRoute';
import { companySelection } from '@/lib/companySelection';

export function HomeRedirect() {
  const { isAuthenticated, isLoading, permissions, user } = useAuth();
  if (isLoading) return <PageSpinner />;
  // The system administrator starts at the company list until a company is chosen.
  if (isAuthenticated && user?.role.name === 'SUPER_ADMIN' && !user.companyId && !companySelection.get()) {
    return <Navigate to="/companies" replace />;
  }
  return <Navigate to={isAuthenticated ? getDefaultRoute(permissions) : '/login'} replace />;
}
