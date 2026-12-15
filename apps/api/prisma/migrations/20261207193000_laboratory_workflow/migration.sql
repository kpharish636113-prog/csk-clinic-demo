CREATE TYPE "LabSampleStatus" AS ENUM (
  'PENDING_COLLECTION',
  'COLLECTED',
  'IN_PROGRESS',
  'COMPLETED',
  'REJECTED'
);

ALTER TABLE "LabOrder"
  ADD COLUMN "sampleStatus" "LabSampleStatus" NOT NULL DEFAULT 'PENDING_COLLECTION',
  ADD COLUMN "resultText" TEXT,
  ADD COLUMN "reportFileName" TEXT,
  ADD COLUMN "reportFileType" TEXT,
  ADD COLUMN "reportFileData" TEXT,
  ADD COLUMN "resultEnteredAt" TIMESTAMP(3),
  ADD COLUMN "completedAt" TIMESTAMP(3),
  ADD COLUMN "cancelledAt" TIMESTAMP(3);

ALTER TABLE "ProcedureOrder"
  ADD COLUMN "sampleStatus" "LabSampleStatus" NOT NULL DEFAULT 'PENDING_COLLECTION',
  ADD COLUMN "resultText" TEXT,
  ADD COLUMN "reportFileName" TEXT,
  ADD COLUMN "reportFileType" TEXT,
  ADD COLUMN "reportFileData" TEXT,
  ADD COLUMN "resultEnteredAt" TIMESTAMP(3),
  ADD COLUMN "completedAt" TIMESTAMP(3),
  ADD COLUMN "cancelledAt" TIMESTAMP(3);
