import { Router } from 'express';
import authRoutes from './auth.routes';
import userRoutes from './user.routes';
import categoryRoutes from './category.routes';
import unitRoutes from './unit.routes';
import supplierRoutes from './supplier.routes';
import warehouseRoutes from './warehouse.routes';
import productRoutes from './product.routes';
import purchaseRoutes from './purchase.routes';
import requisitionRoutes from './requisition.routes';
import goodsReceiptRoutes from './goodsReceipt.routes';
import returnRoutes from './return.routes';
import stockRoutes from './stock.routes';
import inventoryRoutes from './inventory.routes';
import stockMovementRoutes from './stockMovement.routes';
import wastageRoutes from './wastage.routes';
import recipeRoutes from './recipe.routes';
import saleRoutes from './sale.routes';
import roleRoutes from './role.routes';
import permissionRoutes from './permission.routes';
import auditLogRoutes from './auditLog.routes';
import expenseRoutes from './expense.routes';
import productionRoutes from './production.routes';
import analyticsRoutes from './analytics.routes';
import companyRoutes from './company.routes';
import { authenticate, requireCompany } from '../middleware/auth';

const router = Router();

// Business data always belongs to a company: these routes need one (see middleware/auth.ts).
const inCompany = [authenticate, requireCompany];

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/categories', ...inCompany, categoryRoutes);
router.use('/units', ...inCompany, unitRoutes);
router.use('/suppliers', ...inCompany, supplierRoutes);
router.use('/warehouses', ...inCompany, warehouseRoutes);
router.use('/products', ...inCompany, productRoutes);
router.use('/purchases', ...inCompany, purchaseRoutes);
router.use('/requisitions', ...inCompany, requisitionRoutes);
router.use('/goods-receipts', ...inCompany, goodsReceiptRoutes);
router.use('/returns', ...inCompany, returnRoutes);
router.use('/stock', ...inCompany, stockRoutes);
router.use('/inventory', ...inCompany, inventoryRoutes);
router.use('/stock-movements', ...inCompany, stockMovementRoutes);
router.use('/wastage', ...inCompany, wastageRoutes);
router.use('/recipes', ...inCompany, recipeRoutes);
router.use('/sales', ...inCompany, saleRoutes);
router.use('/expenses', ...inCompany, expenseRoutes);
router.use('/production', ...inCompany, productionRoutes);
router.use('/roles', roleRoutes);
router.use('/permissions', permissionRoutes);
router.use('/audit-logs', auditLogRoutes);
router.use('/analytics', ...inCompany, analyticsRoutes);
router.use('/companies', companyRoutes);

export default router;
