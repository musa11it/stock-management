-- CreateEnum
CREATE TYPE "RequisitionIssueMode" AS ENUM ('ISSUE', 'TRANSFER');

-- AlterEnum
ALTER TYPE "ReferenceType" ADD VALUE 'REQUISITION';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RequisitionStatus" ADD VALUE 'PARTIALLY_FULFILLED';
ALTER TYPE "RequisitionStatus" ADD VALUE 'FULFILLED';

-- AlterTable
ALTER TABLE "requisition_items" ADD COLUMN     "issuedQty" DECIMAL(14,3) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "requisition_issues" (
    "id" TEXT NOT NULL,
    "requisitionItemId" TEXT NOT NULL,
    "fromWarehouseId" TEXT NOT NULL,
    "mode" "RequisitionIssueMode" NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unitCost" DECIMAL(14,4),
    "issuedById" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requisition_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "requisition_issues_requisitionItemId_idx" ON "requisition_issues"("requisitionItemId");

-- AddForeignKey
ALTER TABLE "requisition_issues" ADD CONSTRAINT "requisition_issues_requisitionItemId_fkey" FOREIGN KEY ("requisitionItemId") REFERENCES "requisition_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisition_issues" ADD CONSTRAINT "requisition_issues_fromWarehouseId_fkey" FOREIGN KEY ("fromWarehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisition_issues" ADD CONSTRAINT "requisition_issues_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- New permission: fill a requisition from existing stock. SUPER_ADMIN has it through '*';
-- MANAGER gets it by default unless an admin has already customised MANAGER's permissions.
INSERT INTO "permissions" ("id", "key", "module", "action", "description")
VALUES (gen_random_uuid()::text, 'requisitions.issue', 'requisitions', 'issue', 'issue requisitions')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("id", "roleId", "permissionId")
SELECT gen_random_uuid()::text, r."id", p."id"
FROM "roles" r, "permissions" p
WHERE r."name" = 'MANAGER' AND r."permissionsCustomized" = false AND p."key" = 'requisitions.issue'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
