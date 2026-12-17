CREATE TYPE "PrescriptionTemplateStatus" AS ENUM ('DRAFT', 'PENDING_VERIFICATION', 'APPROVED', 'ACTIVE', 'INACTIVE', 'ARCHIVED');
CREATE TYPE "ConsumableBundleStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'INACTIVE', 'ARCHIVED');

CREATE TABLE "PrescriptionTemplate" (
  "id" UUID NOT NULL,
  "clinicId" UUID NOT NULL,
  "sourceRowKey" TEXT NOT NULL,
  "diagnosis" TEXT NOT NULL,
  "templateNumber" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" "PrescriptionTemplateStatus" NOT NULL DEFAULT 'DRAFT',
  "version" INTEGER NOT NULL DEFAULT 1,
  "favourite" BOOLEAN NOT NULL DEFAULT false,
  "sourceSheet" TEXT,
  "sourceRow" INTEGER,
  "sourceNote" TEXT,
  "createdById" UUID NOT NULL,
  "approvedById" UUID,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PrescriptionTemplate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PrescriptionTemplate_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PrescriptionTemplate_clinicId_sourceRowKey_key" ON "PrescriptionTemplate"("clinicId", "sourceRowKey");
CREATE UNIQUE INDEX "PrescriptionTemplate_clinicId_id_key" ON "PrescriptionTemplate"("clinicId", "id");
CREATE INDEX "PrescriptionTemplate_clinicId_diagnosis_status_idx" ON "PrescriptionTemplate"("clinicId", "diagnosis", "status");

CREATE TABLE "PrescriptionTemplateItem" (
  "id" UUID NOT NULL,
  "clinicId" UUID NOT NULL,
  "templateId" UUID NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "medicationName" TEXT NOT NULL,
  "dosageFrequency" TEXT,
  "quantityVolume" TEXT,
  "duration" TEXT,
  "instructions" TEXT,
  "verification" TEXT,
  "sourceRow" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrescriptionTemplateItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PrescriptionTemplateItem_clinicId_templateId_fkey" FOREIGN KEY ("clinicId", "templateId") REFERENCES "PrescriptionTemplate"("clinicId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PrescriptionTemplateItem_clinicId_id_key" ON "PrescriptionTemplateItem"("clinicId", "id");
CREATE INDEX "PrescriptionTemplateItem_clinicId_templateId_sortOrder_idx" ON "PrescriptionTemplateItem"("clinicId", "templateId", "sortOrder");

CREATE TABLE "ConsumableBundle" (
  "id" UUID NOT NULL,
  "clinicId" UUID NOT NULL,
  "sourceRowKey" TEXT NOT NULL,
  "drugOrFluidName" TEXT NOT NULL,
  "strength" TEXT,
  "status" "ConsumableBundleStatus" NOT NULL DEFAULT 'DRAFT',
  "version" INTEGER NOT NULL DEFAULT 1,
  "sourceSheet" TEXT,
  "sourceRow" INTEGER,
  "sourceNote" TEXT,
  "createdById" UUID NOT NULL,
  "approvedById" UUID,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ConsumableBundle_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsumableBundle_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ConsumableBundle_clinicId_sourceRowKey_key" ON "ConsumableBundle"("clinicId", "sourceRowKey");
CREATE UNIQUE INDEX "ConsumableBundle_clinicId_id_key" ON "ConsumableBundle"("clinicId", "id");
CREATE INDEX "ConsumableBundle_clinicId_drugOrFluidName_status_idx" ON "ConsumableBundle"("clinicId", "drugOrFluidName", "status");

CREATE TABLE "ConsumableBundleItem" (
  "id" UUID NOT NULL,
  "clinicId" UUID NOT NULL,
  "bundleId" UUID NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "consumableName" TEXT NOT NULL,
  "typeOrNote" TEXT,
  "quantityPerUse" INTEGER NOT NULL DEFAULT 1,
  "alternativeGroup" TEXT,
  "required" BOOLEAN NOT NULL DEFAULT true,
  "sourceRow" INTEGER,
  CONSTRAINT "ConsumableBundleItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsumableBundleItem_clinicId_bundleId_fkey" FOREIGN KEY ("clinicId", "bundleId") REFERENCES "ConsumableBundle"("clinicId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ConsumableBundleItem_clinicId_id_key" ON "ConsumableBundleItem"("clinicId", "id");
CREATE INDEX "ConsumableBundleItem_clinicId_bundleId_sortOrder_idx" ON "ConsumableBundleItem"("clinicId", "bundleId", "sortOrder");

ALTER TABLE "PrescriptionTemplate" ADD COLUMN "investigations" JSONB;
ALTER TABLE "PrescriptionTemplate" ADD COLUMN "clinicalAdvice" TEXT;
ALTER TABLE "PrescriptionTemplate" ADD COLUMN "dietaryAdvice" TEXT;
ALTER TABLE "PrescriptionTemplate" ADD COLUMN "followUpInstructions" TEXT;

ALTER TABLE "PrescriptionTemplateItem" ADD COLUMN "itemType" TEXT NOT NULL DEFAULT 'MEDICINE';
ALTER TABLE "PrescriptionTemplateItem" ADD COLUMN "strength" TEXT;
ALTER TABLE "PrescriptionTemplateItem" ADD COLUMN "dose" TEXT;
ALTER TABLE "PrescriptionTemplateItem" ADD COLUMN "route" TEXT;
ALTER TABLE "PrescriptionTemplateItem" ADD COLUMN "frequency" TEXT;
ALTER TABLE "PrescriptionTemplateItem" ADD COLUMN "foodTiming" TEXT;
ALTER TABLE "PrescriptionTemplateItem" ADD COLUMN "medicineId" UUID;
