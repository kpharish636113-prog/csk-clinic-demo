CREATE TYPE "TemperatureUnit" AS ENUM ('CELSIUS', 'FAHRENHEIT');

CREATE TABLE "PatientVitals" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "encounterId" UUID NOT NULL,
    "recordedById" UUID NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "systolicMmHg" INTEGER,
    "diastolicMmHg" INTEGER,
    "pulseBpm" INTEGER,
    "temperatureC" DECIMAL(5,2),
    "temperatureF" DECIMAL(5,2),
    "temperatureEnteredUnit" "TemperatureUnit",
    "spo2Percent" DECIMAL(5,2),
    "cbgMgDl" DECIMAL(7,2),
    "heightCm" DECIMAL(6,2),
    "weightKg" DECIMAL(6,2),
    "bmi" DECIMAL(7,2),
    CONSTRAINT "PatientVitals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PatientVitals_blood_pressure_check"
      CHECK (
        ("systolicMmHg" IS NULL AND "diastolicMmHg" IS NULL)
        OR (
          "systolicMmHg" IS NOT NULL
          AND "diastolicMmHg" IS NOT NULL
          AND
          "systolicMmHg" BETWEEN 40 AND 300
          AND "diastolicMmHg" BETWEEN 20 AND 200
          AND "systolicMmHg" > "diastolicMmHg"
        )
      ),
    CONSTRAINT "PatientVitals_pulse_check"
      CHECK ("pulseBpm" IS NULL OR "pulseBpm" BETWEEN 20 AND 300),
    CONSTRAINT "PatientVitals_temperature_check"
      CHECK ("temperatureC" IS NULL OR "temperatureC" BETWEEN 0 AND 60),
    CONSTRAINT "PatientVitals_temperature_fields_check"
      CHECK (
        ("temperatureC" IS NULL AND "temperatureF" IS NULL AND "temperatureEnteredUnit" IS NULL)
        OR (
          "temperatureC" IS NOT NULL
          AND "temperatureF" BETWEEN 32 AND 140
          AND "temperatureEnteredUnit" IS NOT NULL
        )
      ),
    CONSTRAINT "PatientVitals_spo2_check"
      CHECK ("spo2Percent" IS NULL OR "spo2Percent" BETWEEN 0 AND 100),
    CONSTRAINT "PatientVitals_cbg_check"
      CHECK ("cbgMgDl" IS NULL OR "cbgMgDl" BETWEEN 0 AND 2000),
    CONSTRAINT "PatientVitals_height_check"
      CHECK ("heightCm" IS NULL OR "heightCm" BETWEEN 20 AND 300),
    CONSTRAINT "PatientVitals_weight_check"
      CHECK ("weightKg" IS NULL OR "weightKg" BETWEEN 0.1 AND 1000),
    CONSTRAINT "PatientVitals_bmi_check"
      CHECK ("bmi" IS NULL OR "bmi" > 0),
    CONSTRAINT "PatientVitals_reading_check"
      CHECK (
        "systolicMmHg" IS NOT NULL
        OR "pulseBpm" IS NOT NULL
        OR "temperatureC" IS NOT NULL
        OR "spo2Percent" IS NOT NULL
        OR "cbgMgDl" IS NOT NULL
        OR "heightCm" IS NOT NULL
        OR "weightKg" IS NOT NULL
      )
);

CREATE UNIQUE INDEX "PatientVitals_clinicId_id_key"
  ON "PatientVitals"("clinicId", "id");
CREATE UNIQUE INDEX "PatientVitals_clinicId_encounterId_key"
  ON "PatientVitals"("clinicId", "encounterId");
CREATE INDEX "PatientVitals_clinicId_patientId_recordedAt_idx"
  ON "PatientVitals"("clinicId", "patientId", "recordedAt");

ALTER TABLE "PatientVitals"
  ADD CONSTRAINT "PatientVitals_clinicId_fkey"
  FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatientVitals"
  ADD CONSTRAINT "PatientVitals_patientId_fkey"
  FOREIGN KEY ("clinicId", "patientId") REFERENCES "Patient"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatientVitals"
  ADD CONSTRAINT "PatientVitals_encounterId_fkey"
  FOREIGN KEY ("clinicId", "encounterId") REFERENCES "PatientEncounter"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatientVitals"
  ADD CONSTRAINT "PatientVitals_recordedById_fkey"
  FOREIGN KEY ("clinicId", "recordedById") REFERENCES "User"("clinicId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "PatientVitals" (
  "id", "clinicId", "patientId", "encounterId", "recordedById", "recordedAt",
  "systolicMmHg", "diastolicMmHg", "pulseBpm", "temperatureC", "temperatureF",
  "temperatureEnteredUnit", "spo2Percent", "cbgMgDl", "heightCm", "weightKg", "bmi"
)
SELECT
  gen_random_uuid(),
  encounter."clinicId",
  encounter."patientId",
  encounter."id",
  encounter."createdById",
  encounter."createdAt",
  CASE WHEN encounter."bloodPressure" ~ '^[0-9]{1,3}/[0-9]{1,3}$'
      AND split_part(encounter."bloodPressure", '/', 1)::INTEGER BETWEEN 40 AND 300
      AND split_part(encounter."bloodPressure", '/', 2)::INTEGER BETWEEN 20 AND 200
      AND split_part(encounter."bloodPressure", '/', 1)::INTEGER
        > split_part(encounter."bloodPressure", '/', 2)::INTEGER
    THEN split_part(encounter."bloodPressure", '/', 1)::INTEGER END,
  CASE WHEN encounter."bloodPressure" ~ '^[0-9]{1,3}/[0-9]{1,3}$'
      AND split_part(encounter."bloodPressure", '/', 1)::INTEGER BETWEEN 40 AND 300
      AND split_part(encounter."bloodPressure", '/', 2)::INTEGER BETWEEN 20 AND 200
      AND split_part(encounter."bloodPressure", '/', 1)::INTEGER
        > split_part(encounter."bloodPressure", '/', 2)::INTEGER
    THEN split_part(encounter."bloodPressure", '/', 2)::INTEGER END,
  CASE WHEN encounter."pulseBpm" BETWEEN 20 AND 300 THEN encounter."pulseBpm" END,
  CASE WHEN encounter."temperatureC" BETWEEN 0 AND 60 THEN encounter."temperatureC" END,
  CASE WHEN encounter."temperatureC" BETWEEN 0 AND 60
    THEN round((encounter."temperatureC" * 9 / 5 + 32)::numeric, 2) END,
  CASE WHEN encounter."temperatureC" BETWEEN 0 AND 60 THEN 'CELSIUS'::"TemperatureUnit" END,
  CASE WHEN encounter."spo2Percent" BETWEEN 0 AND 100 THEN encounter."spo2Percent" END,
  CASE WHEN encounter."cbgMgDl" BETWEEN 0 AND 2000 THEN encounter."cbgMgDl" END,
  CASE WHEN encounter."heightCm" BETWEEN 20 AND 300 THEN encounter."heightCm" END,
  CASE WHEN encounter."weightKg" BETWEEN 0.1 AND 1000 THEN encounter."weightKg" END,
  COALESCE(
    CASE WHEN encounter."bmi" > 0 THEN encounter."bmi" END,
    CASE
      WHEN encounter."heightCm" BETWEEN 20 AND 300 AND encounter."weightKg" BETWEEN 0.1 AND 1000
      THEN round((encounter."weightKg" / power(encounter."heightCm" / 100, 2))::numeric, 2)
    END
  )
FROM "PatientEncounter" encounter
WHERE
  (
    encounter."bloodPressure" ~ '^[0-9]{1,3}/[0-9]{1,3}$'
    AND split_part(encounter."bloodPressure", '/', 1)::INTEGER BETWEEN 40 AND 300
    AND split_part(encounter."bloodPressure", '/', 2)::INTEGER BETWEEN 20 AND 200
    AND split_part(encounter."bloodPressure", '/', 1)::INTEGER
      > split_part(encounter."bloodPressure", '/', 2)::INTEGER
  )
  OR encounter."pulseBpm" BETWEEN 20 AND 300
  OR encounter."temperatureC" BETWEEN 0 AND 60
  OR encounter."spo2Percent" BETWEEN 0 AND 100
  OR encounter."cbgMgDl" BETWEEN 0 AND 2000
  OR encounter."heightCm" BETWEEN 20 AND 300
  OR encounter."weightKg" BETWEEN 0.1 AND 1000
  OR encounter."bmi" > 0;
