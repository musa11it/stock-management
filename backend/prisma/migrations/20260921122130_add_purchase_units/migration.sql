-- AlterTable
ALTER TABLE "purchase_items" ADD COLUMN     "conversionFactor" DECIMAL(14,4),
ADD COLUMN     "purchaseQuantity" DECIMAL(14,3),
ADD COLUMN     "purchaseUnitCost" DECIMAL(14,4),
ADD COLUMN     "purchaseUnitId" TEXT;

-- CreateTable
CREATE TABLE "product_purchase_units" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "conversionFactor" DECIMAL(14,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_purchase_units_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_purchase_units_productId_unitId_key" ON "product_purchase_units"("productId", "unitId");

-- AddForeignKey
ALTER TABLE "product_purchase_units" ADD CONSTRAINT "product_purchase_units_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_purchase_units" ADD CONSTRAINT "product_purchase_units_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_purchaseUnitId_fkey" FOREIGN KEY ("purchaseUnitId") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;
