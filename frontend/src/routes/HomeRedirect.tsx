import { Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { PageSpinner } from '@/components/ui/Spinner';
import { getDefaultRoute } from '@/lib/defaultRoute';

export function HomeRedirect() {
  const { isAuthenticated, isLoading, permissions } = useAuth();
  if (isLoading) return <PageSpinner />;
  return <Navigate to={isAuthenticated ? getDefaultRoute(permissions) : '/login'} replace />;
}
