CREATE TABLE "UserRoleAssignment" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "UserRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserRoleAssignment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserRoleAssignment_clinicId_userId_role_key"
    ON "UserRoleAssignment"("clinicId", "userId", "role");
CREATE INDEX "UserRoleAssignment_clinicId_userId_idx"
    ON "UserRoleAssignment"("clinicId", "userId");
CREATE INDEX "UserRoleAssignment_clinicId_role_idx"
    ON "UserRoleAssignment"("clinicId", "role");

ALTER TABLE "UserRoleAssignment"
    ADD CONSTRAINT "UserRoleAssignment_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "UserRoleAssignment" ("id", "clinicId", "userId", "role")
SELECT gen_random_uuid(), "clinicId", "id", "role"
FROM "User";

INSERT INTO "UserRoleAssignment" ("id", "clinicId", "userId", "role")
SELECT gen_random_uuid(), "clinicId", "id", 'DOCTOR'
FROM "User"
WHERE "role" IN ('CLINIC_OWNER', 'CLINIC_ADMIN')
ON CONFLICT ("clinicId", "userId", "role") DO NOTHING;
