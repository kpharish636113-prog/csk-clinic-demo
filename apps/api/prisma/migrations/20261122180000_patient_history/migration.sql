CREATE TYPE "MedicalConditionStatus" AS ENUM ('ACTIVE', 'CONTROLLED', 'RESOLVED');

CREATE TABLE "PatientMedicalCondition" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "condition" TEXT NOT NULL,
    "diagnosedAt" DATE,
    "currentMedication" TEXT,
    "previousTreatment" TEXT,
    "status" "MedicalConditionStatus" NOT NULL DEFAULT 'ACTIVE',
    "doctorRemarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PatientMedicalCondition_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PatientMedicalCondition_condition_check" CHECK (length(trim("condition")) > 0)
);

CREATE TABLE "FamilyHistoryMember" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "relationship" TEXT NOT NULL,
    "customRelationship" TEXT,
    "ageAtDiagnosis" INTEGER,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FamilyHistoryMember_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FamilyHistoryMember_relationship_check" CHECK (length(trim("relationship")) > 0),
    CONSTRAINT "FamilyHistoryMember_age_check" CHECK ("ageAtDiagnosis" IS NULL OR "ageAtDiagnosis" BETWEEN 0 AND 130)
);

CREATE TABLE "FamilyHistoryCondition" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "familyMemberId" UUID NOT NULL,
    "condition" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FamilyHistoryCondition_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FamilyHistoryCondition_condition_check" CHECK (length(trim("condition")) > 0)
);

CREATE TABLE "PatientPersonalHistory" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "alcohol" BOOLEAN,
    "alcoholFrequency" TEXT,
    "alcoholQuantity" TEXT,
    "smoking" BOOLEAN,
    "smokingDuration" TEXT,
    "tobaccoChewing" BOOLEAN,
    "tobaccoDuration" TEXT,
    "coffeePerDay" INTEGER,
    "teaPerDay" INTEGER,
    "sleepAdequate" BOOLEAN,
    "sleepingHours" DECIMAL(4,1),
    "otherHabits" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PatientPersonalHistory_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PatientPersonalHistory_coffee_check" CHECK ("coffeePerDay" IS NULL OR "coffeePerDay" BETWEEN 0 AND 100),
    CONSTRAINT "PatientPersonalHistory_tea_check" CHECK ("teaPerDay" IS NULL OR "teaPerDay" BETWEEN 0 AND 100),
    CONSTRAINT "PatientPersonalHistory_sleep_check" CHECK ("sleepingHours" IS NULL OR "sleepingHours" BETWEEN 0 AND 24)
);

CREATE TABLE "PatientFemaleHistory" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "menstrualCycle" TEXT,
    "lastMenstrualPeriod" DATE,
    "cycleDurationDays" INTEGER,
    "menstrualComplaints" TEXT,
    "whiteDischarge" BOOLEAN,
    "dischargeDuration" TEXT,
    "associatedSymptoms" TEXT,
    "doctorRemarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PatientFemaleHistory_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PatientFemaleHistory_cycle_check" CHECK ("menstrualCycle" IS NULL OR "menstrualCycle" IN ('REGULAR', 'IRREGULAR')),
    CONSTRAINT "PatientFemaleHistory_duration_check" CHECK ("cycleDurationDays" IS NULL OR "cycleDurationDays" BETWEEN 1 AND 120)
);

CREATE UNIQUE INDEX "PatientMedicalCondition_clinicId_id_key"
  ON "PatientMedicalCondition"("clinicId", "id");
CREATE INDEX "PatientMedicalCondition_clinicId_patientId_status_createdAt_idx"
  ON "PatientMedicalCondition"("clinicId", "patientId", "status", "createdAt");
CREATE UNIQUE INDEX "FamilyHistoryMember_clinicId_id_key"
  ON "FamilyHistoryMember"("clinicId", "id");
CREATE INDEX "FamilyHistoryMember_clinicId_patientId_createdAt_idx"
  ON "FamilyHistoryMember"("clinicId", "patientId", "createdAt");
CREATE UNIQUE INDEX "FamilyHistoryCondition_clinicId_id_key"
  ON "FamilyHistoryCondition"("clinicId", "id");
CREATE INDEX "FamilyHistoryCondition_clinicId_familyMemberId_idx"
  ON "FamilyHistoryCondition"("clinicId", "familyMemberId");
CREATE UNIQUE INDEX "PatientPersonalHistory_clinicId_id_key"
  ON "PatientPersonalHistory"("clinicId", "id");
CREATE UNIQUE INDEX "PatientPersonalHistory_clinicId_patientId_key"
  ON "PatientPersonalHistory"("clinicId", "patientId");
CREATE UNIQUE INDEX "PatientFemaleHistory_clinicId_id_key"
  ON "PatientFemaleHistory"("clinicId", "id");
CREATE UNIQUE INDEX "PatientFemaleHistory_clinicId_patientId_key"
  ON "PatientFemaleHistory"("clinicId", "patientId");

ALTER TABLE "PatientMedicalCondition"
  ADD CONSTRAINT "PatientMedicalCondition_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatientMedicalCondition"
  ADD CONSTRAINT "PatientMedicalCondition_patientId_fkey"
  FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FamilyHistoryMember"
  ADD CONSTRAINT "FamilyHistoryMember_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FamilyHistoryMember"
  ADD CONSTRAINT "FamilyHistoryMember_patientId_fkey"
  FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FamilyHistoryCondition"
  ADD CONSTRAINT "FamilyHistoryCondition_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FamilyHistoryCondition"
  ADD CONSTRAINT "FamilyHistoryCondition_familyMemberId_fkey"
  FOREIGN KEY ("clinicId", "familyMemberId") REFERENCES "FamilyHistoryMember"("clinicId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PatientPersonalHistory"
  ADD CONSTRAINT "PatientPersonalHistory_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatientPersonalHistory"
  ADD CONSTRAINT "PatientPersonalHistory_patientId_fkey"
  FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PatientFemaleHistory"
  ADD CONSTRAINT "PatientFemaleHistory_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatientFemaleHistory"
  ADD CONSTRAINT "PatientFemaleHistory_patientId_fkey"
  FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
