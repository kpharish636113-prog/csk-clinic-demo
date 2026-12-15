ALTER TYPE "UserRole" ADD VALUE 'CUSTOM';

CREATE TYPE "StaffEmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY');
CREATE TYPE "StaffStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');
CREATE TYPE "StaffAttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'ON_LEAVE');
CREATE TYPE "StaffLeaveType" AS ENUM ('CASUAL', 'SICK', 'EARNED', 'EMERGENCY', 'UNPAID', 'OTHER');
CREATE TYPE "StaffLeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

ALTER TABLE "User" ADD COLUMN "staffRoleId" UUID;
ALTER TABLE "Clinic" ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';

CREATE TABLE "StaffIdSequence" (
    "clinicId" UUID NOT NULL,
    "lastOrdinal" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "StaffIdSequence_pkey" PRIMARY KEY ("clinicId")
);

CREATE TABLE "StaffRole" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "systemRole" "UserRole",
    "isBuiltIn" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StaffRole_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StaffRolePermission" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "actionKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "StaffRolePermission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StaffProfile" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "employeeId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "dateOfBirth" DATE,
    "gender" "Gender",
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "photoDataUrl" TEXT,
    "signatureDataUrl" TEXT,
    "jobTitle" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "roleId" UUID NOT NULL,
    "joiningDate" DATE NOT NULL,
    "employmentType" "StaffEmploymentType" NOT NULL,
    "status" "StaffStatus" NOT NULL DEFAULT 'ACTIVE',
    "reportingManagerId" UUID,
    "loginUserId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StaffProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StaffAttendance" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "attendanceDate" DATE NOT NULL,
    "status" "StaffAttendanceStatus" NOT NULL DEFAULT 'PRESENT',
    "checkInAt" TIMESTAMP(3),
    "checkOutAt" TIMESTAMP(3),
    "notes" VARCHAR(500),
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StaffAttendance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StaffLeaveRequest" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "leaveType" "StaffLeaveType" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "numberOfDays" INTEGER NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "supportingDocumentName" TEXT,
    "supportingDocumentType" TEXT,
    "supportingDocumentData" TEXT,
    "status" "StaffLeaveStatus" NOT NULL DEFAULT 'PENDING',
    "rejectionRemarks" VARCHAR(1000),
    "createdById" UUID NOT NULL,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StaffLeaveRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StaffInvitation" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffInvitation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StaffRole_clinicId_id_key" ON "StaffRole"("clinicId", "id");
CREATE UNIQUE INDEX "StaffRole_clinicId_key_key" ON "StaffRole"("clinicId", "key");
CREATE UNIQUE INDEX "StaffRole_clinicId_systemRole_key" ON "StaffRole"("clinicId", "systemRole");
CREATE INDEX "StaffRole_clinicId_isBuiltIn_name_idx" ON "StaffRole"("clinicId", "isBuiltIn", "name");

CREATE UNIQUE INDEX "StaffRolePermission_clinicId_id_key" ON "StaffRolePermission"("clinicId", "id");
CREATE UNIQUE INDEX "StaffRolePermission_clinicId_roleId_moduleKey_actionKey_key"
    ON "StaffRolePermission"("clinicId", "roleId", "moduleKey", "actionKey");
CREATE INDEX "StaffRolePermission_clinicId_roleId_enabled_idx"
    ON "StaffRolePermission"("clinicId", "roleId", "enabled");

CREATE UNIQUE INDEX "StaffProfile_clinicId_id_key" ON "StaffProfile"("clinicId", "id");
CREATE UNIQUE INDEX "StaffProfile_clinicId_employeeId_key" ON "StaffProfile"("clinicId", "employeeId");
CREATE UNIQUE INDEX "StaffProfile_clinicId_email_key" ON "StaffProfile"("clinicId", "email");
CREATE UNIQUE INDEX "StaffProfile_clinicId_loginUserId_key" ON "StaffProfile"("clinicId", "loginUserId");
CREATE UNIQUE INDEX "StaffProfile_loginUserId_key" ON "StaffProfile"("loginUserId");
CREATE INDEX "StaffProfile_clinicId_firstName_lastName_idx" ON "StaffProfile"("clinicId", "firstName", "lastName");
CREATE INDEX "StaffProfile_clinicId_department_status_idx" ON "StaffProfile"("clinicId", "department", "status");
CREATE INDEX "StaffProfile_clinicId_roleId_status_idx" ON "StaffProfile"("clinicId", "roleId", "status");

CREATE UNIQUE INDEX "StaffAttendance_clinicId_id_key" ON "StaffAttendance"("clinicId", "id");
CREATE UNIQUE INDEX "StaffAttendance_clinicId_staffId_attendanceDate_key"
    ON "StaffAttendance"("clinicId", "staffId", "attendanceDate");
CREATE INDEX "StaffAttendance_clinicId_attendanceDate_status_idx"
    ON "StaffAttendance"("clinicId", "attendanceDate", "status");

CREATE UNIQUE INDEX "StaffLeaveRequest_clinicId_id_key" ON "StaffLeaveRequest"("clinicId", "id");
CREATE INDEX "StaffLeaveRequest_clinicId_staffId_startDate_endDate_idx"
    ON "StaffLeaveRequest"("clinicId", "staffId", "startDate", "endDate");
CREATE INDEX "StaffLeaveRequest_clinicId_status_startDate_idx"
    ON "StaffLeaveRequest"("clinicId", "status", "startDate");

CREATE UNIQUE INDEX "StaffInvitation_tokenHash_key" ON "StaffInvitation"("tokenHash");
CREATE UNIQUE INDEX "StaffInvitation_clinicId_id_key" ON "StaffInvitation"("clinicId", "id");
CREATE INDEX "StaffInvitation_clinicId_staffId_expiresAt_idx"
    ON "StaffInvitation"("clinicId", "staffId", "expiresAt");
CREATE INDEX "User_staffRoleId_idx" ON "User"("staffRoleId");

ALTER TABLE "User"
    ADD CONSTRAINT "User_staffRoleId_fkey"
    FOREIGN KEY ("clinicId", "staffRoleId") REFERENCES "StaffRole"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StaffIdSequence"
    ADD CONSTRAINT "StaffIdSequence_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StaffRole"
    ADD CONSTRAINT "StaffRole_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StaffRolePermission"
    ADD CONSTRAINT "StaffRolePermission_clinicId_roleId_fkey"
    FOREIGN KEY ("clinicId", "roleId") REFERENCES "StaffRole"("clinicId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StaffProfile"
    ADD CONSTRAINT "StaffProfile_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffProfile"
    ADD CONSTRAINT "StaffProfile_clinicId_roleId_fkey"
    FOREIGN KEY ("clinicId", "roleId") REFERENCES "StaffRole"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffProfile"
    ADD CONSTRAINT "StaffProfile_clinicId_loginUserId_fkey"
    FOREIGN KEY ("clinicId", "loginUserId") REFERENCES "User"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffProfile"
    ADD CONSTRAINT "StaffProfile_clinicId_createdById_fkey"
    FOREIGN KEY ("clinicId", "createdById") REFERENCES "User"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffProfile"
    ADD CONSTRAINT "StaffProfile_clinicId_reportingManagerId_fkey"
    FOREIGN KEY ("clinicId", "reportingManagerId") REFERENCES "StaffProfile"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StaffAttendance"
    ADD CONSTRAINT "StaffAttendance_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffAttendance"
    ADD CONSTRAINT "StaffAttendance_clinicId_staffId_fkey"
    FOREIGN KEY ("clinicId", "staffId") REFERENCES "StaffProfile"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffAttendance"
    ADD CONSTRAINT "StaffAttendance_clinicId_recordedById_fkey"
    FOREIGN KEY ("clinicId", "recordedById") REFERENCES "User"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StaffLeaveRequest"
    ADD CONSTRAINT "StaffLeaveRequest_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffLeaveRequest"
    ADD CONSTRAINT "StaffLeaveRequest_clinicId_staffId_fkey"
    FOREIGN KEY ("clinicId", "staffId") REFERENCES "StaffProfile"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffLeaveRequest"
    ADD CONSTRAINT "StaffLeaveRequest_clinicId_createdById_fkey"
    FOREIGN KEY ("clinicId", "createdById") REFERENCES "User"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffLeaveRequest"
    ADD CONSTRAINT "StaffLeaveRequest_clinicId_reviewedById_fkey"
    FOREIGN KEY ("clinicId", "reviewedById") REFERENCES "User"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StaffInvitation"
    ADD CONSTRAINT "StaffInvitation_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffInvitation"
    ADD CONSTRAINT "StaffInvitation_clinicId_staffId_fkey"
    FOREIGN KEY ("clinicId", "staffId") REFERENCES "StaffProfile"("clinicId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StaffInvitation"
    ADD CONSTRAINT "StaffInvitation_clinicId_createdById_fkey"
    FOREIGN KEY ("clinicId", "createdById") REFERENCES "User"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
