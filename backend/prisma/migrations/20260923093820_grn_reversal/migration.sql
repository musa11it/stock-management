-- AlterTable
ALTER TABLE "goods_receipt_items" ADD COLUMN     "reversedQty" DECIMAL(14,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "goods_receipts" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT;

-- AlterTable
ALTER TABLE "inventory_batches" ADD COLUMN     "goodsReceiptItemId" TEXT;

-- CreateIndex
CREATE INDEX "inventory_batches_goodsReceiptItemId_idx" ON "inventory_batches"("goodsReceiptItemId");

-- AddForeignKey
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_goodsReceiptItemId_fkey" FOREIGN KEY ("goodsReceiptItemId") REFERENCES "goods_receipt_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: link each existing GRN line to the batch its receipt created (same product,
-- warehouse, cost, expiry and batch label, created in the same receive transaction), so GRNs
-- posted before this migration can also be reversed out of exactly their own stock.
UPDATE "inventory_batches" b
SET "goodsReceiptItemId" = m.gri_id
FROM (
  SELECT DISTINCT ON (gri."id") gri."id" AS gri_id, b2."id" AS batch_id
  FROM "goods_receipt_items" gri
  JOIN "goods_receipts" gr ON gr."id" = gri."goodsReceiptId"
  JOIN "inventory_batches" b2
    ON b2."productId" = gri."productId"
   AND b2."warehouseId" = gr."warehouseId"
   AND b2."unitCost" = gri."unitCost"
   AND b2."expiryDate" IS NOT DISTINCT FROM gri."expiryDate"
   AND b2."batchNumber" IS NOT DISTINCT FROM gri."batchNumber"
   AND b2."createdAt" BETWEEN gr."createdAt" - INTERVAL '60 seconds' AND gr."createdAt" + INTERVAL '5 seconds'
  ORDER BY gri."id", ABS(EXTRACT(EPOCH FROM (b2."createdAt" - gr."createdAt")))
) m
WHERE b."id" = m.batch_id AND b."goodsReceiptItemId" IS NULL;

-- New permission (SUPER_ADMIN already has it through '*'; grant it to other roles from the Roles page).
INSERT INTO "permissions" ("id", "key", "module", "action", "description")
VALUES (gen_random_uuid()::text, 'goods_receipts.cancel', 'goods_receipts', 'cancel', 'cancel goods_receipts')
ON CONFLICT ("key") DO NOTHING;
