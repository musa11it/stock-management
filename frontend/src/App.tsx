import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AuthLayout } from '@/layouts/AuthLayout';
import { DashboardLayout } from '@/layouts/DashboardLayout';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { PermissionRoute } from '@/routes/PermissionRoute';
import { PageSpinner } from '@/components/ui/Spinner';
import { HomeRedirect } from '@/routes/HomeRedirect';

const LoginPage = lazy(() => import('@/pages/auth/LoginPage'));

const DashboardPage = lazy(() => import('@/pages/dashboard/DashboardPage'));

const ProductsPage = lazy(() => import('@/pages/products/ProductsPage'));
const CategoriesPage = lazy(() => import('@/pages/categories/CategoriesPage'));
const UnitsPage = lazy(() => import('@/pages/units/UnitsPage'));
const WarehousesPage = lazy(() => import('@/pages/warehouses/WarehousesPage'));
const InventoryPage = lazy(() => import('@/pages/inventory/InventoryPage'));
const StockMovementsPage = lazy(() => import('@/pages/stock-movements/StockMovementsPage'));

const SuppliersPage = lazy(() => import('@/pages/suppliers/SuppliersPage'));
const PurchasesPage = lazy(() => import('@/pages/purchases/PurchasesPage'));
const PurchaseDetailPage = lazy(() => import('@/pages/purchases/PurchaseDetailPage'));
const GoodsReceiptsPage = lazy(() => import('@/pages/purchases/GoodsReceiptsPage'));
const RequisitionsPage = lazy(() => import('@/pages/requisitions/RequisitionsPage'));
const RequisitionDetailPage = lazy(() => import('@/pages/requisitions/RequisitionDetailPage'));
const ReturnsPage = lazy(() => import('@/pages/returns/ReturnsPage'));

const WastagePage = lazy(() => import('@/pages/wastage/WastagePage'));
const RecipesPage = lazy(() => import('@/pages/recipes/RecipesPage'));
const SalesPage = lazy(() => import('@/pages/sales/SalesPage'));
const ProductionPage = lazy(() => import('@/pages/production/ProductionPage'));

const ExpensesPage = lazy(() => import('@/pages/expenses/ExpensesPage'));
const MyPaymentsPage = lazy(() => import('@/pages/expenses/MyPaymentsPage'));

const UsersPage = lazy(() => import('@/pages/users/UsersPage'));
const CompaniesPage = lazy(() => import('@/pages/companies/CompaniesPage'));
const RolesPage = lazy(() => import('@/pages/roles/RolesPage'));
const AuditLogsPage = lazy(() => import('@/pages/audit-logs/AuditLogsPage'));

const ReportsPage = lazy(() => import('@/pages/reports/ReportsPage'));
const MorePage = lazy(() => import('@/pages/more/MorePage'));
const SettingsPage = lazy(() => import('@/pages/settings/SettingsPage'));

const NotFoundPage = lazy(() => import('@/pages/errors/NotFoundPage'));
const ForbiddenPage = lazy(() => import('@/pages/errors/ForbiddenPage'));

function App() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <Routes>
        <Route path="/" element={<HomeRedirect />} />

        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
        </Route>

        <Route path="/403" element={<ForbiddenPage />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<DashboardLayout />}>
            <Route element={<PermissionRoute permission="reports.read" />}>
              <Route path="/dashboard" element={<DashboardPage />} />
            </Route>

            <Route element={<PermissionRoute permission="products.read" />}>
              <Route path="/products" element={<ProductsPage />} />
            </Route>
            <Route element={<PermissionRoute permission="categories.read" />}>
              <Route path="/categories" element={<CategoriesPage />} />
            </Route>
            <Route element={<PermissionRoute permission="units.read" />}>
              <Route path="/units" element={<UnitsPage />} />
            </Route>
            <Route element={<PermissionRoute permission="warehouses.read" />}>
              <Route path="/warehouses" element={<WarehousesPage />} />
            </Route>
            <Route element={<PermissionRoute permission="stock.read" />}>
              <Route path="/inventory" element={<InventoryPage />} />
              <Route path="/stock-movements" element={<StockMovementsPage />} />
            </Route>

            <Route element={<PermissionRoute permission="suppliers.read" />}>
              <Route path="/suppliers" element={<SuppliersPage />} />
            </Route>
            <Route element={<PermissionRoute permission="purchases.read" />}>
              <Route path="/purchases" element={<PurchasesPage />} />
              <Route path="/purchases/:id" element={<PurchaseDetailPage />} />
            </Route>
            <Route element={<PermissionRoute permission="requisitions.read" />}>
              <Route path="/requisitions" element={<RequisitionsPage />} />
              <Route path="/requisitions/:id" element={<RequisitionDetailPage />} />
            </Route>
            <Route element={<PermissionRoute permission="goods_receipts.read" />}>
              <Route path="/goods-receipts" element={<GoodsReceiptsPage />} />
            </Route>
            <Route element={<PermissionRoute permission="returns.read" />}>
              <Route path="/returns" element={<ReturnsPage />} />
            </Route>

            <Route element={<PermissionRoute permission="wastage.read" />}>
              <Route path="/wastage" element={<WastagePage />} />
            </Route>
            <Route element={<PermissionRoute permission="recipes.read" />}>
              <Route path="/recipes" element={<RecipesPage />} />
            </Route>
            <Route element={<PermissionRoute permission="sales.read" />}>
              <Route path="/sales" element={<SalesPage />} />
            </Route>
            <Route element={<PermissionRoute permission="production.read" />}>
              <Route path="/production" element={<ProductionPage />} />
            </Route>

            <Route element={<PermissionRoute permission="expenses.read" />}>
              <Route path="/expenses" element={<ExpensesPage />} />
            </Route>
            <Route element={<PermissionRoute roles={['STAFF', 'MANAGER']} />}>
              <Route path="/my-payments" element={<MyPaymentsPage />} />
            </Route>

            <Route element={<PermissionRoute roles={['SUPER_ADMIN']} />}>
              <Route path="/companies" element={<CompaniesPage />} />
            </Route>
            <Route element={<PermissionRoute permission="users.read" />}>
              <Route path="/users" element={<UsersPage />} />
            </Route>
            <Route element={<PermissionRoute permission="roles.read" />}>
              <Route path="/roles" element={<RolesPage />} />
            </Route>
            <Route element={<PermissionRoute permission="audit_logs.read" />}>
              <Route path="/audit-logs" element={<AuditLogsPage />} />
            </Route>

            <Route element={<PermissionRoute permission="reports.read" />}>
              <Route path="/reports" element={<ReportsPage />} />
            </Route>

            <Route path="/more" element={<MorePage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

export default App;

