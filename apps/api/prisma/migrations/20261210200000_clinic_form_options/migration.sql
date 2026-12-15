CREATE TABLE "ClinicFormOption" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "category" VARCHAR(64) NOT NULL,
    "value" VARCHAR(120) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicFormOption_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClinicFormOption_clinicId_fkey"
        FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ClinicFormOption_clinicId_category_value_key"
    ON "ClinicFormOption"("clinicId", "category", "value");
CREATE INDEX "ClinicFormOption_clinicId_category_active_sortOrder_idx"
    ON "ClinicFormOption"("clinicId", "category", "active", "sortOrder");
