ALTER TYPE "MedicationAdministrationStatus" ADD VALUE 'HELD';

ALTER TABLE "InvoiceItem"
  ADD COLUMN "prescriptionMedicationId" UUID,
  ADD COLUMN "nursingOrderId" UUID;

CREATE INDEX "InvoiceItem_clinicId_prescriptionMedicationId_idx"
  ON "InvoiceItem"("clinicId", "prescriptionMedicationId");
CREATE INDEX "InvoiceItem_clinicId_nursingOrderId_idx"
  ON "InvoiceItem"("clinicId", "nursingOrderId");

ALTER TABLE "InvoiceItem"
  ADD CONSTRAINT "InvoiceItem_clinicId_prescriptionMedicationId_fkey"
  FOREIGN KEY ("clinicId", "prescriptionMedicationId")
  REFERENCES "PrescriptionMedication"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvoiceItem"
  ADD CONSTRAINT "InvoiceItem_clinicId_nursingOrderId_fkey"
  FOREIGN KEY ("clinicId", "nursingOrderId")
  REFERENCES "NursingOrder"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
