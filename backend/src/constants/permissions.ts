export const PERMISSIONS = [
  'users.read', 'users.create', 'users.update', 'users.delete',
  'roles.read', 'roles.create', 'roles.update', 'roles.delete', 'roles.assign',
  'permissions.read', 'permissions.assign',
  'products.read', 'products.create', 'products.update', 'products.delete',
  'categories.read', 'categories.create', 'categories.update', 'categories.delete',
  'units.read', 'units.create', 'units.update', 'units.delete',
  'suppliers.read', 'suppliers.create', 'suppliers.update', 'suppliers.delete',
  'purchases.read', 'purchases.create', 'purchases.update', 'purchases.delete', 'purchases.receive', 'purchases.close',
  'requisitions.read', 'requisitions.create', 'requisitions.update', 'requisitions.submit', 'requisitions.approve', 'requisitions.reject', 'requisitions.issue',
  'goods_receipts.read', 'goods_receipts.cancel',
  'returns.read', 'returns.create', 'returns.approve',
  'warehouses.read', 'warehouses.create', 'warehouses.update', 'warehouses.delete',
  'stock.read', 'stock.adjust', 'stock.transfer', 'stock.consume',
  'wastage.read', 'wastage.create', 'wastage.approve',
  'recipes.read', 'recipes.create', 'recipes.update', 'recipes.delete',
  'menu.read', 'menu.create', 'menu.update', 'menu.delete',
  'sales.read', 'sales.create', 'sales.update', 'sales.delete',
  'orders.create', 'orders.read',
  'production.read', 'production.create', 'production.complete',
  'expenses.read', 'expenses.create',
  'reports.read',
  'settings.manage',
  'audit_logs.read',
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number];

// SUPER_ADMIN holds the real '*' wildcard permission (seeded once, see seed.ts) rather than a
// hardcoded bypass - resolveAccess() (authorization.service.ts) treats it like any other
// permission, so a custom role could also be granted '*' if desired. This map is only the
// *initial* data a fresh database is seeded with for the 3 non-wildcard built-in roles; after
// that, RolePermission rows in the database are the live, admin-editable source of truth (see
// seed.ts's "only seed a role with zero existing rows" behavior).
export const ROLE_PERMISSIONS: Record<'MANAGER' | 'STAFF' | 'RETAIL_USER', PermissionKey[]> = {
  MANAGER: [
    'products.read', 'products.create', 'products.update', 'products.delete',
    'categories.read', 'categories.create', 'categories.update', 'categories.delete',
    'units.read', 'units.create', 'units.update',
    'suppliers.read', 'suppliers.create', 'suppliers.update', 'suppliers.delete',
    'purchases.read', 'purchases.create', 'purchases.update', 'purchases.receive', 'purchases.close',
    'requisitions.read', 'requisitions.create', 'requisitions.update', 'requisitions.submit', 'requisitions.approve', 'requisitions.reject', 'requisitions.issue',
    'goods_receipts.read',
    'returns.read', 'returns.create', 'returns.approve',
    'warehouses.read',
    'stock.read', 'stock.adjust', 'stock.transfer', 'stock.consume',
    'wastage.read', 'wastage.create', 'wastage.approve',
    'recipes.read', 'recipes.create', 'recipes.update', 'recipes.delete',
    'menu.read', 'menu.create', 'menu.update', 'menu.delete',
    'sales.read', 'sales.create', 'sales.update',
    'production.read', 'production.create', 'production.complete',
    'expenses.read', 'expenses.create',
    'reports.read',
    'users.read',
  ],
  // Operational only: can view assigned stock, record consumption, report wastage, and take/
  // check on customer orders via the POS-style Sales screen. Deliberately excludes supplier
  // and purchase visibility (that's procurement, a MANAGER concern) and recipe definitions
  // (menu/recipe composition is also MANAGER-owned) - staff don't need either to do their job.
  STAFF: [
    'products.read',
    'categories.read',
    'units.read',
    'warehouses.read',
    'stock.read', 'stock.consume',
    'wastage.read', 'wastage.create',
    // Staff can request items (requisitions) and flag damaged/wrong deliveries (returns) and
    // see receiving history, but approving requisitions/returns and running purchases/GRNs stays
    // MANAGER-only, same as purchases.* above.
    'requisitions.read', 'requisitions.create',
    'goods_receipts.read',
    'returns.read', 'returns.create',
    'menu.read',
    'sales.read', 'sales.create', 'sales.update',
  ],
  RETAIL_USER: [
    'orders.create', 'orders.read',
  ],
};
