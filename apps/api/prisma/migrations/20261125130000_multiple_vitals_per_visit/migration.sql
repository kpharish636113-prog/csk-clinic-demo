DROP INDEX "PatientVitals_clinicId_encounterId_key";

CREATE INDEX "PatientVitals_clinicId_encounterId_recordedAt_idx"
  ON "PatientVitals"("clinicId", "encounterId", "recordedAt");
