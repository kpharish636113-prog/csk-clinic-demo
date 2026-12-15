CREATE TYPE "NursingOrderStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');
CREATE TYPE "MedicationAdministrationStatus" AS ENUM ('PENDING', 'DUE', 'ADMINISTERED', 'PARTIALLY_ADMINISTERED', 'MISSED', 'REFUSED', 'CANCELLED');
CREATE TYPE "LabProcedureStatus" AS ENUM ('REQUESTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE "InvoiceRefundStatus" AS ENUM ('COMPLETED', 'CANCELLED');

CREATE TABLE "NursingOrder" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "clinicId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "encounterId" UUID NOT NULL,
  "prescriptionMedicationId" UUID,
  "createdById" UUID NOT NULL,
  "orderType" TEXT NOT NULL,
  "medicineName" TEXT NOT NULL,
  "dosage" TEXT,
  "route" TEXT,
  "frequency" TEXT,
  "scheduledAt" TIMESTAMP(3),
  "instructions" TEXT,
  "allergyWarning" TEXT,
  "status" "NursingOrderStatus" NOT NULL DEFAULT 'PENDING',
  "billableQuantity" INTEGER NOT NULL DEFAULT 0,
  "billedQuantity" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "NursingOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MedicationAdministration" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "clinicId" UUID NOT NULL,
  "nursingOrderId" UUID NOT NULL,
  "administeredById" UUID NOT NULL,
  "status" "MedicationAdministrationStatus" NOT NULL,
  "scheduledAt" TIMESTAMP(3),
  "administeredAt" TIMESTAMP(3),
  "quantity" INTEGER NOT NULL DEFAULT 0,
  "reason" TEXT,
  "notes" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "stockMovementId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "MedicationAdministration_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LabOrder" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "clinicId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "encounterId" UUID NOT NULL,
  "confirmedById" UUID,
  "name" TEXT NOT NULL,
  "instructions" TEXT,
  "status" "LabProcedureStatus" NOT NULL DEFAULT 'REQUESTED',
  "billable" BOOLEAN NOT NULL DEFAULT true,
  "billed" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "LabOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProcedureOrder" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "clinicId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "encounterId" UUID NOT NULL,
  "confirmedById" UUID,
  "name" TEXT NOT NULL,
  "instructions" TEXT,
  "status" "LabProcedureStatus" NOT NULL DEFAULT 'REQUESTED',
  "billable" BOOLEAN NOT NULL DEFAULT true,
  "billed" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ProcedureOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InvoiceRefund" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "clinicId" UUID NOT NULL,
  "invoiceId" UUID NOT NULL,
  "refundedById" UUID NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "reason" TEXT NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "reference" TEXT,
  "status" "InvoiceRefundStatus" NOT NULL DEFAULT 'COMPLETED',
  "refundedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "InvoiceRefund_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NursingOrder_clinicId_id_key" ON "NursingOrder"("clinicId", "id");
CREATE INDEX "NursingOrder_clinicId_encounterId_status_idx" ON "NursingOrder"("clinicId", "encounterId", "status");
CREATE INDEX "NursingOrder_clinicId_patientId_createdAt_idx" ON "NursingOrder"("clinicId", "patientId", "createdAt");

CREATE UNIQUE INDEX "MedicationAdministration_clinicId_id_key" ON "MedicationAdministration"("clinicId", "id");
CREATE UNIQUE INDEX "MedicationAdministration_clinicId_nursingOrderId_idempotencyK_key" ON "MedicationAdministration"("clinicId", "nursingOrderId", "idempotencyKey");
CREATE INDEX "MedicationAdministration_clinicId_nursingOrderId_status_idx" ON "MedicationAdministration"("clinicId", "nursingOrderId", "status");
CREATE INDEX "MedicationAdministration_clinicId_administeredAt_idx" ON "MedicationAdministration"("clinicId", "administeredAt");

CREATE UNIQUE INDEX "LabOrder_clinicId_id_key" ON "LabOrder"("clinicId", "id");
CREATE INDEX "LabOrder_clinicId_encounterId_status_idx" ON "LabOrder"("clinicId", "encounterId", "status");
CREATE UNIQUE INDEX "ProcedureOrder_clinicId_id_key" ON "ProcedureOrder"("clinicId", "id");
CREATE INDEX "ProcedureOrder_clinicId_encounterId_status_idx" ON "ProcedureOrder"("clinicId", "encounterId", "status");
CREATE UNIQUE INDEX "InvoiceRefund_clinicId_id_key" ON "InvoiceRefund"("clinicId", "id");
CREATE INDEX "InvoiceRefund_clinicId_invoiceId_refundedAt_idx" ON "InvoiceRefund"("clinicId", "invoiceId", "refundedAt");

ALTER TABLE "NursingOrder" ADD CONSTRAINT "NursingOrder_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NursingOrder" ADD CONSTRAINT "NursingOrder_clinicId_patientId_fkey" FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NursingOrder" ADD CONSTRAINT "NursingOrder_clinicId_encounterId_fkey" FOREIGN KEY ("clinicId", "encounterId") REFERENCES "PatientEncounter"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NursingOrder" ADD CONSTRAINT "NursingOrder_clinicId_prescriptionMedicationId_fkey" FOREIGN KEY ("clinicId", "prescriptionMedicationId") REFERENCES "PrescriptionMedication"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NursingOrder" ADD CONSTRAINT "NursingOrder_clinicId_createdById_fkey" FOREIGN KEY ("clinicId", "createdById") REFERENCES "User"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MedicationAdministration" ADD CONSTRAINT "MedicationAdministration_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MedicationAdministration" ADD CONSTRAINT "MedicationAdministration_clinicId_nursingOrderId_fkey" FOREIGN KEY ("clinicId", "nursingOrderId") REFERENCES "NursingOrder"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MedicationAdministration" ADD CONSTRAINT "MedicationAdministration_clinicId_administeredById_fkey" FOREIGN KEY ("clinicId", "administeredById") REFERENCES "User"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LabOrder" ADD CONSTRAINT "LabOrder_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabOrder" ADD CONSTRAINT "LabOrder_clinicId_patientId_fkey" FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabOrder" ADD CONSTRAINT "LabOrder_clinicId_encounterId_fkey" FOREIGN KEY ("clinicId", "encounterId") REFERENCES "PatientEncounter"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabOrder" ADD CONSTRAINT "LabOrder_clinicId_confirmedById_fkey" FOREIGN KEY ("clinicId", "confirmedById") REFERENCES "User"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProcedureOrder" ADD CONSTRAINT "ProcedureOrder_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcedureOrder" ADD CONSTRAINT "ProcedureOrder_clinicId_patientId_fkey" FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcedureOrder" ADD CONSTRAINT "ProcedureOrder_clinicId_encounterId_fkey" FOREIGN KEY ("clinicId", "encounterId") REFERENCES "PatientEncounter"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcedureOrder" ADD CONSTRAINT "ProcedureOrder_clinicId_confirmedById_fkey" FOREIGN KEY ("clinicId", "confirmedById") REFERENCES "User"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InvoiceRefund" ADD CONSTRAINT "InvoiceRefund_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvoiceRefund" ADD CONSTRAINT "InvoiceRefund_clinicId_invoiceId_fkey" FOREIGN KEY ("clinicId", "invoiceId") REFERENCES "Invoice"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvoiceRefund" ADD CONSTRAINT "InvoiceRefund_clinicId_refundedById_fkey" FOREIGN KEY ("clinicId", "refundedById") REFERENCES "User"("clinicId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
