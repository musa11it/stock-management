import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  Package,
  Tags,
  Ruler,
  Warehouse,
  ArrowLeftRight,
  Truck,
  ShoppingCart,
  Trash2,
  Layers,
  Receipt,
  Users,
  ShieldCheck,
  BarChart3,
  Settings,
  ClipboardList,
  Wallet,
  Factory,
  FileText,
  PackageCheck,
  Undo2,
  Boxes,
  HandCoins,
  Menu,
  Building2,
} from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  permission?: string;
  /** Restricts visibility to these roles regardless of permission (SUPER_ADMIN always passes). Use when a page is self-scoped rather than permission-gated. */
  roles?: string[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const navGroups: NavGroup[] = [
  {
    title: 'Platform',
    items: [{ label: 'Companies', to: '/companies', icon: Building2, roles: ['SUPER_ADMIN'] }],
  },
  {
    title: 'Overview',
    items: [
      { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard, permission: 'reports.read' },
      { label: 'Reports', to: '/reports', icon: BarChart3, permission: 'reports.read' },
    ],
  },
  {
    title: 'Sales & money',
    items: [
      { label: 'Sales', to: '/sales', icon: Receipt, permission: 'sales.read' },
      { label: 'Expenses', to: '/expenses', icon: Wallet, permission: 'expenses.read' },
      { label: 'My Payments', to: '/my-payments', icon: HandCoins, roles: ['STAFF', 'MANAGER'] },
    ],
  },
  {
    title: 'Stock',
    items: [
      { label: 'Products', to: '/products', icon: Package, permission: 'products.read' },
      { label: 'Stock Levels', to: '/inventory', icon: Boxes, permission: 'stock.read' },
      { label: 'Stock Movements', to: '/stock-movements', icon: ArrowLeftRight, permission: 'stock.read' },
      { label: 'Damage & Loss', to: '/wastage', icon: Trash2, permission: 'wastage.read' },
    ],
  },
  {
    title: 'Purchasing',
    items: [
      { label: 'Vendors', to: '/suppliers', icon: Truck, permission: 'suppliers.read' },
      { label: 'Purchases', to: '/purchases', icon: ShoppingCart, permission: 'purchases.read' },
      { label: 'Requisitions', to: '/requisitions', icon: FileText, permission: 'requisitions.read' },
      { label: 'Goods Receipts', to: '/goods-receipts', icon: PackageCheck, permission: 'goods_receipts.read' },
      { label: 'Returns', to: '/returns', icon: Undo2, permission: 'returns.read' },
    ],
  },
  {
    title: 'Production',
    items: [
      { label: 'Production', to: '/production', icon: Factory, permission: 'production.read' },
      { label: 'Assembly Lists', to: '/recipes', icon: Layers, permission: 'recipes.read' },
    ],
  },
  {
    title: 'Setup',
    items: [
      { label: 'Categories', to: '/categories', icon: Tags, permission: 'categories.read' },
      { label: 'Units', to: '/units', icon: Ruler, permission: 'units.read' },
      { label: 'Warehouses', to: '/warehouses', icon: Warehouse, permission: 'warehouses.read' },
      { label: 'Users', to: '/users', icon: Users, permission: 'users.read' },
      { label: 'Roles & Permissions', to: '/roles', icon: ShieldCheck, permission: 'roles.read' },
      { label: 'Audit Logs', to: '/audit-logs', icon: ClipboardList, permission: 'audit_logs.read' },
      { label: 'Settings', to: '/settings', icon: Settings },
    ],
  },
];

/** Phone tab bar: the everyday screens, then "More" for everything else. */
export const bottomTabs: NavItem[] = [
  { label: 'Home', to: '/dashboard', icon: LayoutDashboard, permission: 'reports.read' },
  { label: 'Stock', to: '/inventory', icon: Boxes, permission: 'stock.read' },
  { label: 'Sell', to: '/sales', icon: Receipt, permission: 'sales.read' },
  { label: 'Buy', to: '/purchases', icon: ShoppingCart, permission: 'purchases.read' },
  { label: 'Products', to: '/products', icon: Package, permission: 'products.read' },
  { label: 'More', to: '/more', icon: Menu },
];
