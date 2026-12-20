-- CreateTable
CREATE TABLE "purchase_item_allocations" (
    "id" TEXT NOT NULL,
    "purchaseItemId" TEXT NOT NULL,
    "requisitionItemId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_item_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "purchase_item_allocations_requisitionItemId_idx" ON "purchase_item_allocations"("requisitionItemId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_item_allocations_purchaseItemId_requisitionItemId_key" ON "purchase_item_allocations"("purchaseItemId", "requisitionItemId");

-- AddForeignKey
ALTER TABLE "purchase_item_allocations" ADD CONSTRAINT "purchase_item_allocations_purchaseItemId_fkey" FOREIGN KEY ("purchaseItemId") REFERENCES "purchase_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_item_allocations" ADD CONSTRAINT "purchase_item_allocations_requisitionItemId_fkey" FOREIGN KEY ("requisitionItemId") REFERENCES "requisition_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
