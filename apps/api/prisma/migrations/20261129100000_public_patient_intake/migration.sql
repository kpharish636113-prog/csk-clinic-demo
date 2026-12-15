CREATE TABLE "PatientIntakeSubmission" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "email" TEXT,
    "consentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PatientIntakeSubmission_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PatientIntakeSubmission_clinicId_createdAt_idx"
    ON "PatientIntakeSubmission"("clinicId", "createdAt");

ALTER TABLE "PatientIntakeSubmission"
    ADD CONSTRAINT "PatientIntakeSubmission_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
