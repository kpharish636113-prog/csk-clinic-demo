ALTER TABLE "Patient"
  ADD COLUMN "city" TEXT,
  ADD COLUMN "state" TEXT,
  ADD COLUMN "postalCode" TEXT,
  ADD COLUMN "relationToAccount" TEXT,
  ADD COLUMN "emergencyContactName" TEXT,
  ADD COLUMN "emergencyContactRelationship" TEXT,
  ADD COLUMN "emergencyPhone" TEXT,
  ADD COLUMN "insuranceSumInsured" DECIMAL(12,2),
  ADD COLUMN "profilePhotoDataUrl" TEXT;
