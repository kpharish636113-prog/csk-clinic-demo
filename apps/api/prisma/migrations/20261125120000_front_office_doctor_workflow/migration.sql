ALTER TYPE "QueueTokenPriority" ADD VALUE 'URGENT';

CREATE TYPE "PatientVisitType" AS ENUM ('NEW', 'EXISTING');
CREATE TYPE "HeightUnit" AS ENUM ('CENTIMETERS', 'FEET_INCHES');
CREATE TYPE "WeightUnit" AS ENUM ('KILOGRAMS', 'POUNDS');

ALTER TABLE "Clinic"
  ADD COLUMN "vitalReferenceRanges" JSONB;

ALTER TABLE "Patient"
  ADD COLUMN "registeredById" UUID;

ALTER TABLE "Patient"
  ADD CONSTRAINT "Patient_registeredById_fkey"
  FOREIGN KEY ("clinicId", "registeredById") REFERENCES "User"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "QueueToken"
  ADD COLUMN "patientType" "PatientVisitType" NOT NULL DEFAULT 'EXISTING',
  ADD COLUMN "department" TEXT;

ALTER TABLE "PatientVitals"
  ADD COLUMN "respiratoryRateBpm" INTEGER,
  ADD COLUMN "heightEnteredValue" TEXT,
  ADD COLUMN "heightEnteredUnit" "HeightUnit",
  ADD COLUMN "weightEnteredValue" DECIMAL(7,2),
  ADD COLUMN "weightEnteredUnit" "WeightUnit";

ALTER TABLE "PatientVitals"
  ADD CONSTRAINT "PatientVitals_respiratory_rate_check"
  CHECK ("respiratoryRateBpm" IS NULL OR "respiratoryRateBpm" BETWEEN 0 AND 200);

ALTER TABLE "PatientVitals"
  DROP CONSTRAINT "PatientVitals_reading_check";

ALTER TABLE "PatientVitals"
  ADD CONSTRAINT "PatientVitals_reading_check"
  CHECK (
    "systolicMmHg" IS NOT NULL
    OR "pulseBpm" IS NOT NULL
    OR "temperatureC" IS NOT NULL
    OR "respiratoryRateBpm" IS NOT NULL
    OR "spo2Percent" IS NOT NULL
    OR "cbgMgDl" IS NOT NULL
    OR "heightCm" IS NOT NULL
    OR "weightKg" IS NOT NULL
  );
