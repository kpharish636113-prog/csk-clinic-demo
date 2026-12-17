CREATE TABLE "Diagnosis" (
  "id" UUID NOT NULL,
  "clinicId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "icdCode" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Diagnosis_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Diagnosis_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Diagnosis_clinicId_id_key" ON "Diagnosis"("clinicId", "id");
CREATE UNIQUE INDEX "Diagnosis_clinicId_name_key" ON "Diagnosis"("clinicId", "name");
CREATE INDEX "Diagnosis_clinicId_active_name_idx" ON "Diagnosis"("clinicId", "active", "name");

CREATE TABLE "DiagnosisAlias" (
  "id" UUID NOT NULL,
  "clinicId" UUID NOT NULL,
  "diagnosisId" UUID NOT NULL,
  "alias" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DiagnosisAlias_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DiagnosisAlias_clinicId_diagnosisId_fkey" FOREIGN KEY ("clinicId", "diagnosisId") REFERENCES "Diagnosis"("clinicId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "DiagnosisAlias_clinicId_diagnosisId_alias_key" ON "DiagnosisAlias"("clinicId", "diagnosisId", "alias");
CREATE INDEX "DiagnosisAlias_clinicId_alias_idx" ON "DiagnosisAlias"("clinicId", "alias");

ALTER TABLE "Diagnosis" ADD COLUMN "system" TEXT NOT NULL DEFAULT 'CLINIC';
ALTER TABLE "Diagnosis" ADD COLUMN "releaseVersion" TEXT;
