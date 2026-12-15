CREATE TYPE "PurchaseOrderStatus" AS ENUM ('ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED');

ALTER TABLE "Clinic" ADD COLUMN "nextPurchaseOrderNumber" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "Supplier" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "taxId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseOrder" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'ORDERED',
    "expectedAt" DATE,
    "notes" TEXT,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseOrderItem" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "purchaseOrderId" UUID NOT NULL,
    "medicineId" UUID NOT NULL,
    "orderedQuantity" INTEGER NOT NULL,
    "receivedQuantity" INTEGER NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(12,2) NOT NULL,
    "lineTotal" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PurchaseOrderItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseReceipt" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "purchaseOrderId" UUID NOT NULL,
    "receivedById" UUID NOT NULL,
    "idempotencyKey" UUID,
    "supplierDocumentNumber" TEXT,
    "notes" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PurchaseReceipt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseReceiptItem" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "purchaseReceiptId" UUID NOT NULL,
    "purchaseOrderItemId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL,
    CONSTRAINT "PurchaseReceiptItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Supplier_clinicId_id_key" ON "Supplier"("clinicId", "id");
CREATE UNIQUE INDEX "Supplier_clinicId_name_key" ON "Supplier"("clinicId", "name");
CREATE INDEX "Supplier_clinicId_active_name_idx" ON "Supplier"("clinicId", "active", "name");

CREATE UNIQUE INDEX "PurchaseOrder_clinicId_id_key" ON "PurchaseOrder"("clinicId", "id");
CREATE UNIQUE INDEX "PurchaseOrder_clinicId_orderNumber_key" ON "PurchaseOrder"("clinicId", "orderNumber");
CREATE INDEX "PurchaseOrder_clinicId_status_createdAt_idx" ON "PurchaseOrder"("clinicId", "status", "createdAt");
CREATE INDEX "PurchaseOrder_clinicId_supplierId_createdAt_idx" ON "PurchaseOrder"("clinicId", "supplierId", "createdAt");

CREATE UNIQUE INDEX "PurchaseOrderItem_clinicId_id_key" ON "PurchaseOrderItem"("clinicId", "id");
CREATE UNIQUE INDEX "PurchaseOrderItem_clinicId_purchaseOrderId_medicineId_key" ON "PurchaseOrderItem"("clinicId", "purchaseOrderId", "medicineId");
CREATE INDEX "PurchaseOrderItem_clinicId_medicineId_idx" ON "PurchaseOrderItem"("clinicId", "medicineId");

CREATE UNIQUE INDEX "PurchaseReceipt_clinicId_id_key" ON "PurchaseReceipt"("clinicId", "id");
CREATE UNIQUE INDEX "PurchaseReceipt_clinicId_idempotencyKey_key" ON "PurchaseReceipt"("clinicId", "idempotencyKey");
CREATE INDEX "PurchaseReceipt_clinicId_purchaseOrderId_receivedAt_idx" ON "PurchaseReceipt"("clinicId", "purchaseOrderId", "receivedAt");

CREATE UNIQUE INDEX "PurchaseReceiptItem_clinicId_id_key" ON "PurchaseReceiptItem"("clinicId", "id");
CREATE UNIQUE INDEX "PurchaseReceiptItem_clinicId_purchaseReceiptId_purchaseOrderItemId_key" ON "PurchaseReceiptItem"("clinicId", "purchaseReceiptId", "purchaseOrderItemId");
CREATE INDEX "PurchaseReceiptItem_clinicId_purchaseOrderItemId_idx" ON "PurchaseReceiptItem"("clinicId", "purchaseOrderItemId");

ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_clinicId_supplierId_fkey" FOREIGN KEY ("clinicId", "supplierId") REFERENCES "Supplier"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_clinicId_createdById_fkey" FOREIGN KEY ("clinicId", "createdById") REFERENCES "User"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_clinicId_purchaseOrderId_fkey" FOREIGN KEY ("clinicId", "purchaseOrderId") REFERENCES "PurchaseOrder"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_clinicId_medicineId_fkey" FOREIGN KEY ("clinicId", "medicineId") REFERENCES "Medicine"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_clinicId_purchaseOrderId_fkey" FOREIGN KEY ("clinicId", "purchaseOrderId") REFERENCES "PurchaseOrder"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_clinicId_receivedById_fkey" FOREIGN KEY ("clinicId", "receivedById") REFERENCES "User"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_clinicId_purchaseReceiptId_fkey" FOREIGN KEY ("clinicId", "purchaseReceiptId") REFERENCES "PurchaseReceipt"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_clinicId_purchaseOrderItemId_fkey" FOREIGN KEY ("clinicId", "purchaseOrderItemId") REFERENCES "PurchaseOrderItem"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
