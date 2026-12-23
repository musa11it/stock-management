/** The 4 seeded starting roles - not an exhaustive list anymore (an admin can create custom roles), kept as a convenience type for UI that wants to special-case them. */
export type BuiltInRoleName = 'SUPER_ADMIN' | 'MANAGER' | 'STAFF';
/** Role names are free text now (see Role.isSystem) - this stays `string`, not a closed union. */
export type RoleName = string;
export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
export type PermissionEffect = 'GRANT' | 'DENY';

export interface Role {
  id: string;
  name: RoleName;
  description?: string | null;
  isSystem: boolean;
  /** Once true, this role's permissions were deliberately edited by an admin and the server never auto-syncs it with code defaults again. */
  permissionsCustomized?: boolean;
}

export interface User {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  status: UserStatus;
  managerId?: string | null;
  lastLoginAt?: string | null;
  createdAt: string;
  role: { id: string; name: RoleName };
  companyId?: string | null;
  company?: { id: string; name?: string | null; email: string; logo?: string | null; currency?: string | null; status?: CompanyStatus } | null;
}

export type CompanyStatus = 'ACTIVE' | 'SUSPENDED';

export interface Company {
  id: string;
  name?: string | null;
  email: string;
  phone?: string | null;
  address?: string | null;
  tin?: string | null;
  currency?: string | null;
  logo?: string | null;
  status: CompanyStatus;
  createdAt: string;
  _count?: { users: number; products: number; sales: number };
}

export interface AuthUser extends User {
  permissions?: string[];
}

export interface Category {
  id: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  _count?: { products: number };
}

export interface Unit {
  id: string;
  name: string;
  abbreviation: string;
}

export interface Warehouse {
  id: string;
  name: string;
  location?: string | null;
  isActive: boolean;
}

export type ProductType = 'RAW_MATERIAL' | 'FINISHED_PRODUCT' | 'DIRECT_SALE' | 'PACKAGING';

/** Another unit a product is bought or sold in - e.g. "Box" for elbows counted in pieces, 1 Box = 50 Piece. */
export interface ProductPurchaseUnit {
  id: string;
  productId: string;
  unitId: string;
  conversionFactor: string;
  /** Price when sold in this unit; null = derived from the base selling price. */
  sellingPrice?: string | null;
  unit: Unit;
}

export interface Product {
  id: string;
  name: string;
  /** The company's own type, used instead of `type` (see backend schema). */
  customType?: string | null;
  description?: string | null;
  categoryId: string;
  unitId: string;
  /** Null for products created before classification existed - see backend schema notes. */
  type?: ProductType | null;
  category: Category;
  unit: Unit;
  minimumStock: string;
  maximumStock?: string | null;
  costPrice: string;
  sellingPrice?: string | null;
  isPerishable: boolean;
  shelfLifeDays?: number | null;
  isActive: boolean;
  /** Alternate units a supplier sells this product in (e.g. Tray = 30 Piece) - see purchase creation. */
  purchaseUnits?: ProductPurchaseUnit[];
  inventories?: Inventory[];
}

export interface Inventory {
  id: string;
  productId: string;
  warehouseId: string;
  quantity: string;
  averageCost: string;
  /** Soonest expiry among this product/warehouse's active batches - null if non-perishable or no dated batches remain. */
  nearestExpiry?: string | null;
  isExpired?: boolean;
  isNearExpiry?: boolean;
  product: Product;
  warehouse: Warehouse;
}

export type StockMovementType =
  | 'PURCHASE'
  | 'CONSUMPTION'
  | 'WASTAGE'
  | 'SALE'
  | 'ADJUSTMENT'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'PRODUCTION_CONSUME'
  | 'PRODUCTION_YIELD'
  | 'RETURN_TO_SUPPLIER';

export interface StockMovement {
  id: string;
  productId: string;
  warehouseId: string;
  type: StockMovementType;
  quantity: string;
  unitCost?: string | null;
  previousQuantity: string;
  newQuantity: string;
  reason?: string | null;
  createdAt: string;
  product: Product;
  warehouse: Warehouse;
  createdBy: { id: string; firstName: string; lastName: string };
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  isActive: boolean;
}

export type PurchaseStatus = 'DRAFT' | 'PENDING' | 'RECEIVED' | 'PARTIALLY_RECEIVED' | 'CLOSED' | 'CANCELLED';

/** A PurchaseItem's link back to one requisition line it (fully or partially) fulfills. */
export interface RequisitionItemTrace {
  id: string;
  requisition: { id: string; requisitionNumber: string; requestedBy: { id: string; firstName: string; lastName: string } };
}

/**
 * How much of ONE PurchaseItem's quantity is attributed to ONE requisition item - what makes a
 * "consolidated" PO line (several staff members' requests for the same product rolled into one
 * line) still traceable back to each requester. See PurchaseItem.allocations below.
 */
export interface PurchaseItemAllocation {
  id: string;
  purchaseItemId: string;
  requisitionItemId: string;
  quantity: string;
  requisitionItem: RequisitionItemTrace;
}

export interface PurchaseItem {
  id: string;
  productId: string;
  /** Always in the product's base/stock unit, regardless of what purchase unit was used - see purchaseUnitId/purchaseQuantity below. */
  quantity: string;
  receivedQty: string;
  /** Always cost per base/stock unit - same as quantity. */
  unitCost: string;
  total: string;
  /** Set together when this item was ordered in a purchase unit other than the base unit (e.g. "2 Tray"); null together otherwise. */
  purchaseUnitId?: string | null;
  purchaseQuantity?: string | null;
  purchaseUnitCost?: string | null;
  conversionFactor?: string | null;
  purchaseUnit?: Unit | null;
  /** Set only when this line has exactly ONE requisition source - see `allocations` for the general (single or consolidated) case. */
  requisitionItemId?: string | null;
  requisitionItem?: RequisitionItemTrace | null;
  /** Full per-requester breakdown of this line - one entry when single-sourced, several when consolidated. Empty for an ad hoc line. */
  allocations: PurchaseItemAllocation[];
  /** Explicitly written off via "Close remaining" - never counted as inventory. */
  closedQty: string;
  /** Running total sent back to the supplier via a PurchaseReturn. */
  returnedQty: string;
  product: Product;
}

export type PaymentMethod = 'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'OTHER';

export interface Payment {
  id: string;
  amount: string;
  method: PaymentMethod;
  note?: string | null;
  createdAt: string;
  createdBy: { id: string; firstName: string; lastName: string };
}

export interface Purchase {
  amountPaid: string;
  payments?: Payment[];
  id: string;
  purchaseNumber: string;
  supplierId: string;
  warehouseId: string;
  invoiceNumber?: string | null;
  purchaseDate: string;
  status: PurchaseStatus;
  subtotal: string;
  tax: string;
  discount: string;
  total: string;
  notes?: string | null;
  receivedAt?: string | null;
  supplier: Supplier;
  warehouse: Warehouse;
  createdBy: { id: string; firstName: string; lastName: string };
  items: PurchaseItem[];
}

export type RequisitionStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PARTIALLY_PURCHASED'
  | 'FULLY_PURCHASED'
  | 'PARTIALLY_FULFILLED'
  | 'FULFILLED'
  | 'CLOSED'
  | 'CANCELLED';

export interface RequisitionItem {
  id: string;
  requisitionId: string;
  productId: string;
  quantity: string;
  /** How much of `quantity` has already been placed on a purchase order. */
  purchasedQty: string;
  /** How much of `quantity` was given from existing stock instead. Outstanding = quantity - purchasedQty - issuedQty. */
  issuedQty: string;
  notes?: string | null;
  product: Product;
  issues?: RequisitionIssue[];
}

/** One "filled from stock" event: ISSUE = handed out of the requisition's own warehouse, TRANSFER = moved in from another warehouse. */
export interface RequisitionIssue {
  id: string;
  requisitionItemId: string;
  fromWarehouseId: string;
  mode: 'ISSUE' | 'TRANSFER';
  quantity: string;
  notes?: string | null;
  createdAt: string;
  fromWarehouse: { id: string; name: string };
  issuedBy: { id: string; firstName: string; lastName: string };
}

/** Non-expired stock on hand for a product in one warehouse (GET /requisitions/stock-availability). */
export interface StockAvailability {
  productId: string;
  warehouseId: string;
  warehouseName: string;
  quantity: string;
  expired: string;
  usable: string;
}

export interface Requisition {
  id: string;
  requisitionNumber: string;
  requestedById: string;
  warehouseId: string;
  status: RequisitionStatus;
  reason?: string | null;
  notes?: string | null;
  neededByDate?: string | null;
  approvedById?: string | null;
  approvedAt?: string | null;
  rejectedReason?: string | null;
  createdAt: string;
  requestedBy: { id: string; firstName: string; lastName: string };
  approvedBy?: { id: string; firstName: string; lastName: string } | null;
  warehouse: Warehouse;
  items: RequisitionItem[];
}

export type GrnStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';

export interface GoodsReceiptItem {
  id: string;
  goodsReceiptId: string;
  purchaseItemId: string;
  productId: string;
  receivedQty: string;
  /** Portion of receivedQty later reversed as received by mistake. */
  reversedQty: string;
  unitCost: string;
  batchNumber?: string | null;
  expiryDate?: string | null;
  product: Product;
}

export interface GoodsReceipt {
  id: string;
  grnNumber: string;
  purchaseId: string;
  warehouseId: string;
  supplierId: string;
  receivedById: string;
  receivedDate: string;
  status: GrnStatus;
  notes?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  cancelledBy?: { id: string; firstName: string; lastName: string } | null;
  purchase: { id: string; purchaseNumber: string; status: PurchaseStatus };
  warehouse: Warehouse;
  supplier: Supplier;
  receivedBy: { id: string; firstName: string; lastName: string };
  items: GoodsReceiptItem[];
}

/** Per GRN line: how much can still be deleted, and why the rest can't (GET /goods-receipts/:id/deletable). */
export interface GoodsReceiptDeletableLine {
  goodsReceiptItemId: string;
  remaining: string;
  onReturn: string;
  returnedCompleted: string;
  inStock: string | null;
  deletable: string;
  used: string;
}

export type ReturnStatus = 'REQUESTED' | 'APPROVED' | 'COMPLETED' | 'REJECTED';
export type ReturnReason = 'DAMAGED' | 'EXPIRED' | 'WRONG_ITEM' | 'POOR_QUALITY' | 'OTHER';

export interface ReturnItem {
  id: string;
  returnId: string;
  goodsReceiptItemId: string;
  productId: string;
  quantity: string;
  reason: ReturnReason;
  notes?: string | null;
  product: Product;
  goodsReceiptItem: GoodsReceiptItem & { goodsReceipt: GoodsReceipt };
}

export interface PurchaseReturn {
  id: string;
  returnNumber: string;
  purchaseId: string;
  supplierId: string;
  warehouseId: string;
  status: ReturnStatus;
  requestedById: string;
  approvedById?: string | null;
  approvedAt?: string | null;
  completedAt?: string | null;
  notes?: string | null;
  createdAt: string;
  purchase: { id: string; purchaseNumber: string };
  supplier: Supplier;
  warehouse: Warehouse;
  requestedBy: { id: string; firstName: string; lastName: string };
  approvedBy?: { id: string; firstName: string; lastName: string } | null;
  items: ReturnItem[];
}

export type WastageReason = 'EXPIRED' | 'DAMAGED' | 'SPOILED' | 'BURNED' | 'SPILLED' | 'OTHER';
export type WastageStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface WastageItem {
  id: string;
  productId: string;
  quantity: string;
  unitCost: string;
  product: Product;
}

export interface Wastage {
  id: string;
  wastageNumber: string;
  warehouseId: string;
  reason: WastageReason;
  status: WastageStatus;
  description?: string | null;
  createdAt: string;
  warehouse: Warehouse;
  createdBy: { id: string; firstName: string; lastName: string };
  approvedBy?: { id: string; firstName: string; lastName: string } | null;
  items: WastageItem[];
}

export interface RecipeIngredient {
  id: string;
  productId: string;
  quantity: string;
  product: Product;
}

export interface Recipe {
  id: string;
  name: string;
  description?: string | null;
  /** Optional link to the finished Product it produces, so Production can load it. */
  finishedProductId?: string | null;
  finishedProduct?: Pick<Product, 'id' | 'name'> | null;
  ingredients: RecipeIngredient[];
}





export interface AuditLog {
  id: string;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  user?: { id: string; firstName: string; lastName: string; email: string } | null;
}

export type ExpenseCategory =
  | 'SALARY'
  | 'ELECTRICITY'
  | 'WATER'
  | 'RENT'
  | 'TAX'
  | 'TRANSPORT'
  | 'MAINTENANCE'
  | 'INTERNET'
  | 'MARKETING'
  | 'OTHER';
export type ExpenseStatus = 'PAID';

export interface Expense {
  id: string;
  expenseNumber: string;
  category: ExpenseCategory;
  recipientUserId?: string | null;
  recipientName?: string | null;
  amount: string;
  status: ExpenseStatus;
  description?: string | null;
  createdAt: string;
  createdBy: { id: string; firstName: string; lastName: string; role: { name: RoleName } };
  recipientUser?: { id: string; firstName: string; lastName: string; role: { name: RoleName } } | null;
}

export type ProductionStatus = 'DRAFT' | 'COMPLETED' | 'CANCELLED';

export interface ProductionMaterial {
  id: string;
  productId: string;
  /** Which warehouse this material is drawn from - defaults to the run's sourceWarehouseId if not set. */
  warehouseId?: string | null;
  warehouse?: Warehouse | null;
  quantity: string;
  unitCost: string;
  total: string;
  product: Product;
}

export interface Production {
  id: string;
  productionNumber: string;
  finishedProductId: string;
  plannedQuantity: string;
  actualQuantity?: string | null;
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  status: ProductionStatus;
  unitCost?: string | null;
  totalCost?: string | null;
  batchNumber?: string | null;
  notes?: string | null;
  createdAt: string;
  completedAt?: string | null;
  finishedProduct: Product;
  sourceWarehouse: Warehouse;
  destinationWarehouse: Warehouse;
  createdBy: { id: string; firstName: string; lastName: string; role: { name: RoleName } };
  materials: ProductionMaterial[];
}

export interface Permission {
  id: string;
  key: string;
  module: string;
  action: string;
  description?: string | null;
}

export interface RoleWithPermissions extends Role {
  permissions: { permission: Permission }[];
  _count?: { users: number; additionalUsers: number };
}

/** One requisition/purchase-style "who did this" reference, reused for role assignment/override audit trails. */
export interface UserRef {
  id: string;
  firstName: string;
  lastName: string;
}

export interface UserRoleAssignment {
  id: string;
  role: { id: string; name: RoleName; isSystem?: boolean };
}

export interface UserPermissionOverride {
  id: string;
  permission: Permission;
  effect: PermissionEffect;
  reason?: string | null;
  createdBy: UserRef;
  createdAt: string;
}

/** One resolved permission a user effectively holds, and why - what the "Manage Access" panel shows. */
export interface EffectivePermission {
  key: string;
  source: 'role' | 'direct';
  viaRoles?: string[];
}

export interface UserAccess {
  userId: string;
  status: UserStatus;
  primaryRole: { id: string; name: RoleName };
  additionalRoles: UserRoleAssignment[];
  overrides: UserPermissionOverride[];
  effectivePermissions: EffectivePermission[];
  /** What the user's role(s) alone give, before this user's own extra/removed permissions. */
  rolePermissions: string[];
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  meta?: PaginationMeta;
}

export type NetProfitPeriod = 'TODAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL';

export interface NetProfitResult {
  period: NetProfitPeriod;
  periodStart: string | null;
  revenue: number;
  cogs: number;
  grossProfit: number;
  wastageCost: number;
  consumptionCost: number;
  adjustmentLossCost: number;
  adjustmentGainValue: number;
  expenseCost: number;
  netProfit: number;
}

export interface DashboardSummary {
  totalProducts: number;
  inventoryValue: number;
  lowStockCount: number;
  lowStockProducts: Inventory[];
  todayPurchases: { count: number; total: number };
  todaySales: { count: number; total: number };
  todayWastage: { count: number; quantity: number };
  todayProfit: { revenue: number; cogs: number; profit: number };
  todayIngredientUsage: { productId: string; productName: string; unit: string; quantity: number; cost: number }[];
  todayNetProfit: {
    grossProfit: number;
    wastageCost: number;
    consumptionCost: number;
    adjustmentLossCost: number;
    adjustmentGainValue: number;
    expenseCost: number;
    netProfit: number;
  };
  recentStockMovements: StockMovement[];
  salesOverview: { date: string; total: number }[];
}

export type SaleStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED';

export interface SaleItem {
  id: string;
  quantity: string;
  unitPrice: string;
  total: string;
  product?: Product | null;
  unit?: Unit | null;
  /** Only on sales recorded before products were sold directly. */
  menuItem?: { name: string } | null;
}

export interface Sale {
  id: string;
  saleNumber: string;
  status: SaleStatus;
  subtotal: string;
  tax: string;
  discount: string;
  total: string;
  amountPaid: string;
  paymentMethod: PaymentMethod;
  customerName?: string | null;
  customerPhone?: string | null;
  createdAt: string;
  warehouse?: Warehouse | null;
  createdBy: { id: string; firstName: string; lastName: string; role: { name: RoleName } };
  items: SaleItem[];
  payments: Payment[];
}
