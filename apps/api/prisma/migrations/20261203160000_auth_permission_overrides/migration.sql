ALTER TABLE "User"
    ADD COLUMN "mobile" TEXT,
    ADD COLUMN "username" TEXT;

CREATE UNIQUE INDEX "User_mobile_key" ON "User"("mobile");
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

CREATE TABLE "StaffUserPermissionOverride" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "actionKey" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    CONSTRAINT "StaffUserPermissionOverride_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StaffUserPermissionOverride_clinicId_userId_moduleKey_actionKey_key"
    ON "StaffUserPermissionOverride"("clinicId", "userId", "moduleKey", "actionKey");
CREATE INDEX "StaffUserPermissionOverride_clinicId_userId_idx"
    ON "StaffUserPermissionOverride"("clinicId", "userId");

ALTER TABLE "StaffUserPermissionOverride"
    ADD CONSTRAINT "StaffUserPermissionOverride_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
