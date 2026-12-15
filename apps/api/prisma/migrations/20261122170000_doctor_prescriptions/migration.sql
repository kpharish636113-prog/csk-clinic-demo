CREATE TYPE "PrescriptionMedicationSection" AS ENUM ('INJECTION', 'NEBULIZATION', 'TABLET');

CREATE TABLE "ConsultationPrescription" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "encounterId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "doctorName" TEXT NOT NULL,
    "diagnosisName" TEXT,
    "symptoms" TEXT,
    "clinicalObservations" TEXT,
    "doctorNotes" TEXT,
    "ivFluids" JSONB,
    "nextVisitDate" DATE,
    "followUpInstructions" TEXT,
    "investigations" JSONB,
    "referral" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConsultationPrescription_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ConsultationPrescription_revision_check" CHECK ("revision" > 0)
);

CREATE TABLE "PrescriptionMedication" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "prescriptionId" UUID NOT NULL,
    "medicineId" UUID,
    "section" "PrescriptionMedicationSection" NOT NULL,
    "name" TEXT NOT NULL,
    "genericName" TEXT,
    "brand" TEXT,
    "manufacturer" TEXT,
    "dosage" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "route" TEXT,
    "combination" TEXT,
    "morning" BOOLEAN NOT NULL DEFAULT false,
    "afternoon" BOOLEAN NOT NULL DEFAULT false,
    "night" BOOLEAN NOT NULL DEFAULT false,
    "foodTiming" TEXT,
    "durationDays" INTEGER,
    "quantity" INTEGER,
    "instructions" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PrescriptionMedication_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PrescriptionMedication_positive_values_check" CHECK (
      ("durationDays" IS NULL OR "durationDays" > 0) AND
      ("quantity" IS NULL OR "quantity" > 0)
    )
);

CREATE UNIQUE INDEX "ConsultationPrescription_clinicId_id_key"
  ON "ConsultationPrescription"("clinicId", "id");
CREATE UNIQUE INDEX "ConsultationPrescription_clinicId_encounterId_revision_key"
  ON "ConsultationPrescription"("clinicId", "encounterId", "revision");
CREATE INDEX "ConsultationPrescription_clinicId_patientId_createdAt_idx"
  ON "ConsultationPrescription"("clinicId", "patientId", "createdAt");
CREATE INDEX "ConsultationPrescription_clinicId_encounterId_createdAt_idx"
  ON "ConsultationPrescription"("clinicId", "encounterId", "createdAt");

CREATE UNIQUE INDEX "PrescriptionMedication_clinicId_id_key"
  ON "PrescriptionMedication"("clinicId", "id");
CREATE INDEX "PrescriptionMedication_clinicId_prescriptionId_section_idx"
  ON "PrescriptionMedication"("clinicId", "prescriptionId", "section");
CREATE INDEX "PrescriptionMedication_clinicId_medicineId_idx"
  ON "PrescriptionMedication"("clinicId", "medicineId");

ALTER TABLE "ConsultationPrescription"
  ADD CONSTRAINT "ConsultationPrescription_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConsultationPrescription"
  ADD CONSTRAINT "ConsultationPrescription_patientId_fkey"
  FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConsultationPrescription"
  ADD CONSTRAINT "ConsultationPrescription_encounterId_fkey"
  FOREIGN KEY ("clinicId", "encounterId") REFERENCES "PatientEncounter"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConsultationPrescription"
  ADD CONSTRAINT "ConsultationPrescription_createdById_fkey"
  FOREIGN KEY ("clinicId", "createdById") REFERENCES "User"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PrescriptionMedication"
  ADD CONSTRAINT "PrescriptionMedication_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PrescriptionMedication"
  ADD CONSTRAINT "PrescriptionMedication_prescriptionId_fkey"
  FOREIGN KEY ("clinicId", "prescriptionId") REFERENCES "ConsultationPrescription"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PrescriptionMedication"
  ADD CONSTRAINT "PrescriptionMedication_medicineId_fkey"
  FOREIGN KEY ("clinicId", "medicineId") REFERENCES "Medicine"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
