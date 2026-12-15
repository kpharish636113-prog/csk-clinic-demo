ALTER TABLE "Invoice"
  ADD COLUMN "voidedAt" TIMESTAMP(3),
  ADD COLUMN "voidReason" TEXT,
  ADD COLUMN "voidedById" UUID;

ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_clinicId_voidedById_fkey"
  FOREIGN KEY ("clinicId", "voidedById")
  REFERENCES "User"("clinicId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
