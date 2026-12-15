CREATE TABLE "PatientIdSequence" (
  "clinicId" UUID NOT NULL,
  "lastOrdinal" BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT "PatientIdSequence_pkey" PRIMARY KEY ("clinicId"),
  CONSTRAINT "PatientIdSequence_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

WITH formatted_patients AS (
  SELECT
    "clinicId",
    substring(upper("patientCode") from '^([A-Z]+)') AS prefix,
    substring(upper("patientCode") from '([0-9]{2})$')::integer AS suffix
  FROM "Patient"
  WHERE upper("patientCode") ~ '^[A-Z]+[0-9]{2}$'
),
prefix_values AS (
  SELECT
    formatted."clinicId",
    formatted.prefix,
    formatted.suffix,
    SUM(
      (ascii(substr(formatted.prefix, positions.letter_index, 1)) - ascii('A'))::numeric
      * power(26::numeric, length(formatted.prefix) - positions.letter_index)
    ) AS prefix_index
  FROM formatted_patients AS formatted
  CROSS JOIN LATERAL generate_series(1, length(formatted.prefix)) AS positions(letter_index)
  WHERE formatted.suffix BETWEEN 1 AND 99
  GROUP BY formatted."clinicId", formatted.prefix, formatted.suffix
),
patient_ordinals AS (
  SELECT
    "clinicId",
    ((((power(26::numeric, length(prefix)) - 26) / 25) + prefix_index) * 99 + suffix)::bigint AS ordinal
  FROM prefix_values
),
clinic_high_water_marks AS (
  SELECT "clinicId", MAX(ordinal) AS last_ordinal
  FROM patient_ordinals
  GROUP BY "clinicId"
)
INSERT INTO "PatientIdSequence" ("clinicId", "lastOrdinal")
SELECT clinic."id", COALESCE(high_water."last_ordinal", 0)
FROM "Clinic" AS clinic
LEFT JOIN clinic_high_water_marks AS high_water ON high_water."clinicId" = clinic."id";
