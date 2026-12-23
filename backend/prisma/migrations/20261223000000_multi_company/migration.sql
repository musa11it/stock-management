-- Multi-company: every business record now belongs to a company.
-- The production database holds no business data at this point except the default units and
-- "Main Store" the old global seed created; they belong to no company, so they are removed here
-- and every new company gets its own defaults when it is created.
DELETE FROM "units";
DELETE FROM "warehouses";

-- CreateEnum
CREATE TYPE "CompanyStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- DropForeignKey
ALTER TABLE "sale_items" DROP CONSTRAINT "sale_items_menuItemId_fkey";

-- DropIndex
DROP INDEX "categories_name_key";

-- DropIndex
DROP INDEX "expenses_expenseNumber_key";

-- DropIndex
DROP INDEX "goods_receipts_grnNumber_key";

-- DropIndex
DROP INDEX "productions_productionNumber_key";

-- DropIndex
DROP INDEX "products_name_key";

-- DropIndex
DROP INDEX "purchase_returns_returnNumber_key";

-- DropIndex
DROP INDEX "purchases_purchaseNumber_key";

-- DropIndex
DROP INDEX "requisitions_requisitionNumber_key";

-- DropIndex
DROP INDEX "sales_saleNumber_key";

-- DropIndex
DROP INDEX "units_abbreviation_key";

-- DropIndex
DROP INDEX "units_name_key";

-- DropIndex
DROP INDEX "warehouses_name_key";

-- DropIndex
DROP INDEX "wastages_wastageNumber_key";

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "goods_receipt_items" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "goods_receipts" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "inventories" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "inventory_batches" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "menu_items" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "product_purchase_units" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "production_materials" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "productions" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "purchase_item_allocations" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "purchase_items" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "purchase_returns" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "purchases" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "recipe_ingredients" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "recipes" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "requisition_issues" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "requisition_items" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "requisitions" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "return_items" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "sale_items" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "stock_adjustments" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "units" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "warehouses" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "wastage_items" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- AlterTable
ALTER TABLE "wastages" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT current_setting('app.company_id'::text, true);

-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "tin" TEXT,
    "currency" TEXT,
    "logo" TEXT,
    "status" "CompanyStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_email_key" ON "companies"("email");

-- CreateIndex
CREATE INDEX "audit_logs_companyId_idx" ON "audit_logs"("companyId");

-- CreateIndex
CREATE INDEX "categories_companyId_idx" ON "categories"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "categories_companyId_name_key" ON "categories"("companyId", "name");

-- CreateIndex
CREATE INDEX "expenses_companyId_idx" ON "expenses"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_companyId_expenseNumber_key" ON "expenses"("companyId", "expenseNumber");

-- CreateIndex
CREATE INDEX "goods_receipt_items_companyId_idx" ON "goods_receipt_items"("companyId");

-- CreateIndex
CREATE INDEX "goods_receipts_companyId_idx" ON "goods_receipts"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_companyId_grnNumber_key" ON "goods_receipts"("companyId", "grnNumber");

-- CreateIndex
CREATE INDEX "inventories_companyId_idx" ON "inventories"("companyId");

-- CreateIndex
CREATE INDEX "inventory_batches_companyId_idx" ON "inventory_batches"("companyId");

-- CreateIndex
CREATE INDEX "menu_items_companyId_idx" ON "menu_items"("companyId");

-- CreateIndex
CREATE INDEX "notifications_companyId_idx" ON "notifications"("companyId");

-- CreateIndex
CREATE INDEX "payments_companyId_idx" ON "payments"("companyId");

-- CreateIndex
CREATE INDEX "product_purchase_units_companyId_idx" ON "product_purchase_units"("companyId");

-- CreateIndex
CREATE INDEX "production_materials_companyId_idx" ON "production_materials"("companyId");

-- CreateIndex
CREATE INDEX "productions_companyId_idx" ON "productions"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "productions_companyId_productionNumber_key" ON "productions"("companyId", "productionNumber");

-- CreateIndex
CREATE INDEX "products_companyId_idx" ON "products"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "products_companyId_name_key" ON "products"("companyId", "name");

-- CreateIndex
CREATE INDEX "purchase_item_allocations_companyId_idx" ON "purchase_item_allocations"("companyId");

-- CreateIndex
CREATE INDEX "purchase_items_companyId_idx" ON "purchase_items"("companyId");

-- CreateIndex
CREATE INDEX "purchase_returns_companyId_idx" ON "purchase_returns"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_returns_companyId_returnNumber_key" ON "purchase_returns"("companyId", "returnNumber");

-- CreateIndex
CREATE INDEX "purchases_companyId_idx" ON "purchases"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "purchases_companyId_purchaseNumber_key" ON "purchases"("companyId", "purchaseNumber");

-- CreateIndex
CREATE INDEX "recipe_ingredients_companyId_idx" ON "recipe_ingredients"("companyId");

-- CreateIndex
CREATE INDEX "recipes_companyId_idx" ON "recipes"("companyId");

-- CreateIndex
CREATE INDEX "requisition_issues_companyId_idx" ON "requisition_issues"("companyId");

-- CreateIndex
CREATE INDEX "requisition_items_companyId_idx" ON "requisition_items"("companyId");

-- CreateIndex
CREATE INDEX "requisitions_companyId_idx" ON "requisitions"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "requisitions_companyId_requisitionNumber_key" ON "requisitions"("companyId", "requisitionNumber");

-- CreateIndex
CREATE INDEX "return_items_companyId_idx" ON "return_items"("companyId");

-- CreateIndex
CREATE INDEX "sale_items_companyId_idx" ON "sale_items"("companyId");

-- CreateIndex
CREATE INDEX "sales_companyId_idx" ON "sales"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_companyId_saleNumber_key" ON "sales"("companyId", "saleNumber");

-- CreateIndex
CREATE INDEX "stock_adjustments_companyId_idx" ON "stock_adjustments"("companyId");

-- CreateIndex
CREATE INDEX "stock_movements_companyId_idx" ON "stock_movements"("companyId");

-- CreateIndex
CREATE INDEX "suppliers_companyId_idx" ON "suppliers"("companyId");

-- CreateIndex
CREATE INDEX "units_companyId_idx" ON "units"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "units_companyId_name_key" ON "units"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "units_companyId_abbreviation_key" ON "units"("companyId", "abbreviation");

-- CreateIndex
CREATE INDEX "users_companyId_idx" ON "users"("companyId");

-- CreateIndex
CREATE INDEX "warehouses_companyId_idx" ON "warehouses"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_companyId_name_key" ON "warehouses"("companyId", "name");

-- CreateIndex
CREATE INDEX "wastage_items_companyId_idx" ON "wastage_items"("companyId");

-- CreateIndex
CREATE INDEX "wastages_companyId_idx" ON "wastages"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "wastages_companyId_wastageNumber_key" ON "wastages"("companyId", "wastageNumber");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "units" ADD CONSTRAINT "units_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventories" ADD CONSTRAINT "inventories_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productions" ADD CONSTRAINT "productions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_materials" ADD CONSTRAINT "production_materials_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_purchase_units" ADD CONSTRAINT "product_purchase_units_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_item_allocations" ADD CONSTRAINT "purchase_item_allocations_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisition_items" ADD CONSTRAINT "requisition_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisition_issues" ADD CONSTRAINT "requisition_issues_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_items" ADD CONSTRAINT "goods_receipt_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wastages" ADD CONSTRAINT "wastages_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wastage_items" ADD CONSTRAINT "wastage_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

