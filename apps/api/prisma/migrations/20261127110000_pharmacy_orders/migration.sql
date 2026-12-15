CREATE TYPE "PharmacyOrderStatus" AS ENUM ('RECEIVED', 'CONFIRMED', 'READY', 'COMPLETED', 'CANCELLED');
CREATE TYPE "PharmacyOrderChannel" AS ENUM ('PHONE', 'WEBSITE', 'MESSAGING', 'OTHER');

ALTER TABLE "Clinic" ADD COLUMN "nextPharmacyOrderNumber" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "PharmacyOrder" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "channel" "PharmacyOrderChannel" NOT NULL DEFAULT 'OTHER',
    "status" "PharmacyOrderStatus" NOT NULL DEFAULT 'RECEIVED',
    "notes" TEXT,
    "total" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PharmacyOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PharmacyOrderItem" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "medicineId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "lineTotal" DECIMAL(12,2) NOT NULL,
    CONSTRAINT "PharmacyOrderItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PharmacyOrder_clinicId_id_key" ON "PharmacyOrder"("clinicId", "id");
CREATE UNIQUE INDEX "PharmacyOrder_clinicId_orderNumber_key" ON "PharmacyOrder"("clinicId", "orderNumber");
CREATE INDEX "PharmacyOrder_clinicId_status_createdAt_idx" ON "PharmacyOrder"("clinicId", "status", "createdAt");
CREATE INDEX "PharmacyOrder_clinicId_patientId_createdAt_idx" ON "PharmacyOrder"("clinicId", "patientId", "createdAt");

CREATE UNIQUE INDEX "PharmacyOrderItem_clinicId_id_key" ON "PharmacyOrderItem"("clinicId", "id");
CREATE UNIQUE INDEX "PharmacyOrderItem_clinicId_orderId_medicineId_key" ON "PharmacyOrderItem"("clinicId", "orderId", "medicineId");
CREATE INDEX "PharmacyOrderItem_clinicId_medicineId_idx" ON "PharmacyOrderItem"("clinicId", "medicineId");

ALTER TABLE "PharmacyOrder" ADD CONSTRAINT "PharmacyOrder_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PharmacyOrder" ADD CONSTRAINT "PharmacyOrder_clinicId_patientId_fkey" FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PharmacyOrder" ADD CONSTRAINT "PharmacyOrder_clinicId_createdById_fkey" FOREIGN KEY ("clinicId", "createdById") REFERENCES "User"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PharmacyOrderItem" ADD CONSTRAINT "PharmacyOrderItem_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PharmacyOrderItem" ADD CONSTRAINT "PharmacyOrderItem_clinicId_orderId_fkey" FOREIGN KEY ("clinicId", "orderId") REFERENCES "PharmacyOrder"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PharmacyOrderItem" ADD CONSTRAINT "PharmacyOrderItem_clinicId_medicineId_fkey" FOREIGN KEY ("clinicId", "medicineId") REFERENCES "Medicine"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
