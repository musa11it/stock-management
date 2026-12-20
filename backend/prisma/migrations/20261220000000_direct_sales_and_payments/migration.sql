-- Products are sold directly (in any configured unit), and money paid/owed is tracked.
-- Additive for existing data: old menu-item sales are kept as they are.
ALTER TABLE "product_purchase_units" ADD COLUMN "sellingPrice" DECIMAL(14,2);

ALTER TABLE "purchases" ADD COLUMN "amountPaid" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "sales" ADD COLUMN "customerPhone" TEXT,
ADD COLUMN "amountPaid" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "sale_items" ALTER COLUMN "menuItemId" DROP NOT NULL,
ALTER COLUMN "quantity" SET DATA TYPE DECIMAL(14,3),
ADD COLUMN "productId" TEXT,
ADD COLUMN "unitId" TEXT,
ADD COLUMN "conversionFactor" DECIMAL(14,4) NOT NULL DEFAULT 1,
ADD COLUMN "unitCost" DECIMAL(14,4) NOT NULL DEFAULT 0,
ADD COLUMN "stockTaken" JSONB;

CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "saleId" TEXT,
    "purchaseId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- Sales recorded before this existed were paid at the till.
UPDATE "sales" SET "amountPaid" = "total" WHERE "status" = 'COMPLETED';
INSERT INTO "payments" ("id", "saleId", "amount", "method", "createdById", "createdAt")
SELECT gen_random_uuid()::text, "id", "total", "paymentMethod", "createdById", "createdAt"
FROM "sales" WHERE "status" = 'COMPLETED' AND "total" > 0;

CREATE INDEX "payments_saleId_idx" ON "payments"("saleId");
CREATE INDEX "payments_purchaseId_idx" ON "payments"("purchaseId");
CREATE INDEX "payments_createdAt_idx" ON "payments"("createdAt");
CREATE INDEX "sale_items_productId_idx" ON "sale_items"("productId");

ALTER TABLE "payments" ADD CONSTRAINT "payments_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Restaurant-only access that no longer has any screen or endpoint.
DELETE FROM "permissions" WHERE "module" IN ('menu', 'orders');
DELETE FROM "roles" r WHERE r."name" = 'RETAIL_USER'
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u."roleId" = r."id")
  AND NOT EXISTS (SELECT 1 FROM "user_roles" ur WHERE ur."roleId" = r."id");
