ALTER TABLE "AuditLog"
    ADD COLUMN "module" TEXT,
    ADD COLUMN "employeeId" TEXT,
    ADD COLUMN "employeeName" TEXT,
    ADD COLUMN "result" TEXT NOT NULL DEFAULT 'SUCCESS',
    ADD COLUMN "sessionId" TEXT;

CREATE TABLE "AuditChangeDetail" (
    "id" UUID NOT NULL,
    "auditLogId" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "recordType" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "fieldName" TEXT NOT NULL,
    "previousValue" JSONB,
    "newValue" JSONB,
    "changeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditChangeDetail_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AuditChangeDetail_auditLogId_recordType_recordId_fieldName_key"
    ON "AuditChangeDetail"("auditLogId", "recordType", "recordId", "fieldName");
CREATE INDEX "AuditChangeDetail_clinicId_recordType_recordId_idx"
    ON "AuditChangeDetail"("clinicId", "recordType", "recordId");
CREATE INDEX "AuditChangeDetail_clinicId_createdAt_idx"
    ON "AuditChangeDetail"("clinicId", "createdAt");

CREATE INDEX "AuditLog_clinicId_module_createdAt_idx"
    ON "AuditLog"("clinicId", "module", "createdAt");
CREATE INDEX "AuditLog_clinicId_employeeId_createdAt_idx"
    ON "AuditLog"("clinicId", "employeeId", "createdAt");
CREATE INDEX "AuditLog_clinicId_resource_resourceId_idx"
    ON "AuditLog"("clinicId", "resource", "resourceId");

ALTER TABLE "AuditChangeDetail"
    ADD CONSTRAINT "AuditChangeDetail_auditLogId_fkey"
    FOREIGN KEY ("auditLogId") REFERENCES "AuditLog"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "AuditInvestigationNote" (
    "id" UUID NOT NULL,
    "auditLogId" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditInvestigationNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuditInvestigationNote_clinicId_auditLogId_createdAt_idx"
    ON "AuditInvestigationNote"("clinicId", "auditLogId", "createdAt");

ALTER TABLE "AuditInvestigationNote"
    ADD CONSTRAINT "AuditInvestigationNote_auditLogId_fkey"
    FOREIGN KEY ("auditLogId") REFERENCES "AuditLog"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditInvestigationNote"
    ADD CONSTRAINT "AuditInvestigationNote_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION protect_clinic_audit_log()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'AuditLog records are append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_append_only_update
BEFORE UPDATE ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION protect_clinic_audit_log();

CREATE TRIGGER audit_log_append_only_delete
BEFORE DELETE ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION protect_clinic_audit_log();

CREATE TRIGGER audit_change_append_only_update
BEFORE UPDATE ON "AuditChangeDetail"
FOR EACH ROW EXECUTE FUNCTION protect_clinic_audit_log();

CREATE TRIGGER audit_change_append_only_delete
BEFORE DELETE ON "AuditChangeDetail"
FOR EACH ROW EXECUTE FUNCTION protect_clinic_audit_log();
