CREATE TABLE "ClinicService" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ClinicService_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClinicService_price_check" CHECK ("price" >= 0),
    CONSTRAINT "ClinicService_name_check" CHECK (length(trim("name")) > 0),
    CONSTRAINT "ClinicService_code_check" CHECK (length(trim("code")) > 0)
);

CREATE UNIQUE INDEX "ClinicService_clinicId_id_key"
  ON "ClinicService"("clinicId", "id");
CREATE UNIQUE INDEX "ClinicService_clinicId_code_key"
  ON "ClinicService"("clinicId", "code");
CREATE INDEX "ClinicService_clinicId_active_name_idx"
  ON "ClinicService"("clinicId", "active", "name");

ALTER TABLE "InvoiceItem"
  ADD COLUMN "serviceId" UUID;
CREATE INDEX "InvoiceItem_clinicId_serviceId_idx"
  ON "InvoiceItem"("clinicId", "serviceId");
ALTER TABLE "PrescriptionMedication"
  ADD COLUMN "strength" TEXT;

ALTER TABLE "MedicineStockMovement"
  ADD CONSTRAINT "MedicineStockMovement_clinicId_id_key" UNIQUE ("clinicId", "id");

CREATE TABLE "PrescriptionDispense" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "prescriptionMedicationId" UUID NOT NULL,
    "stockMovementId" UUID NOT NULL,
    "dispensedById" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PrescriptionDispense_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PrescriptionDispense_quantity_check" CHECK ("quantity" > 0)
);

CREATE UNIQUE INDEX "PrescriptionDispense_clinicId_id_key"
  ON "PrescriptionDispense"("clinicId", "id");
CREATE UNIQUE INDEX "PrescriptionDispense_stockMovementId_key"
  ON "PrescriptionDispense"("stockMovementId");
CREATE UNIQUE INDEX "PrescriptionDispense_clinicId_stockMovementId_key"
  ON "PrescriptionDispense"("clinicId", "stockMovementId");
CREATE INDEX "PrescriptionDispense_clinicId_prescriptionMedicationId_createdAt_idx"
  ON "PrescriptionDispense"("clinicId", "prescriptionMedicationId", "createdAt");

INSERT INTO "ClinicService" ("id", "clinicId", "code", "name", "price", "updatedAt")
SELECT gen_random_uuid(), clinic."id", service."code", service."name", service."price", CURRENT_TIMESTAMP
FROM "Clinic" clinic
CROSS JOIN (VALUES
  ('IV_INJECTION', 'IV Injection Charge', 50.00),
  ('IV_FLUID_NURSING', 'IV Fluid Nursing Charge', 100.00),
  ('DRESSING', 'Dressing Charge', 100.00),
  ('CATHETER', 'Catheter Charge', 500.00),
  ('CBC', 'CBC', 20.00),
  ('BP', 'BP', 20.00)
) AS service("code", "name", "price")
ON CONFLICT ("clinicId", "code") DO NOTHING;

ALTER TABLE "ClinicService"
  ADD CONSTRAINT "ClinicService_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvoiceItem"
  ADD CONSTRAINT "InvoiceItem_serviceId_fkey"
  FOREIGN KEY ("clinicId", "serviceId") REFERENCES "ClinicService"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PrescriptionDispense"
  ADD CONSTRAINT "PrescriptionDispense_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PrescriptionDispense"
  ADD CONSTRAINT "PrescriptionDispense_prescriptionMedicationId_fkey"
  FOREIGN KEY ("clinicId", "prescriptionMedicationId") REFERENCES "PrescriptionMedication"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PrescriptionDispense"
  ADD CONSTRAINT "PrescriptionDispense_stockMovementId_fkey"
  FOREIGN KEY ("clinicId", "stockMovementId") REFERENCES "MedicineStockMovement"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PrescriptionDispense"
  ADD CONSTRAINT "PrescriptionDispense_dispensedById_fkey"
  FOREIGN KEY ("clinicId", "dispensedById") REFERENCES "User"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
