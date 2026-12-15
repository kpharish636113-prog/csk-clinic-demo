CREATE TYPE "FinanceAccountType" AS ENUM ('CASH', 'BANK', 'OTHER');
CREATE TYPE "FinanceEntryType" AS ENUM ('INCOME', 'EXPENSE');
CREATE TYPE "FinanceEntryStatus" AS ENUM ('PENDING', 'CONFIRMED', 'VOIDED');
CREATE TYPE "FinanceEntryCategory" AS ENUM (
    'CONSULTATION',
    'PHARMACY_SALE',
    'OTHER_INCOME',
    'STAFF_SALARY',
    'OFFICE_EXPENSE',
    'RENT',
    'UTILITIES',
    'SUPPLIES',
    'EQUIPMENT',
    'REFUND',
    'OTHER_EXPENSE'
);
CREATE TYPE "StaffPayrollStatus" AS ENUM ('UNPAID', 'PAID');

CREATE TABLE "StaffPayroll" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "periodStart" DATE NOT NULL,
    "basePay" DECIMAL(12,2) NOT NULL,
    "allowances" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "deductions" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "unpaidLeaveDays" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "leaveDeduction" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "netPay" DECIMAL(12,2) NOT NULL,
    "status" "StaffPayrollStatus" NOT NULL DEFAULT 'UNPAID',
    "paidAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StaffPayroll_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StaffPayroll_nonnegative_amounts_check" CHECK (
        "basePay" >= 0 AND "allowances" >= 0 AND "deductions" >= 0 AND
        "unpaidLeaveDays" >= 0 AND "leaveDeduction" >= 0 AND "netPay" >= 0
    )
);

CREATE TABLE "FinanceAccount" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "accountType" "FinanceAccountType" NOT NULL,
    "openingBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceLedgerEntry" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "entryType" "FinanceEntryType" NOT NULL,
    "category" "FinanceEntryCategory" NOT NULL,
    "status" "FinanceEntryStatus" NOT NULL DEFAULT 'PENDING',
    "amount" DECIMAL(12,2) NOT NULL,
    "entryDate" DATE NOT NULL,
    "description" VARCHAR(240) NOT NULL,
    "reference" VARCHAR(120),
    "invoicePaymentId" UUID,
    "invoiceRefundId" UUID,
    "payrollId" UUID,
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceLedgerEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FinanceLedgerEntry_amount_positive_check" CHECK ("amount" > 0),
    CONSTRAINT "FinanceLedgerEntry_single_source_check" CHECK (
        NOT ("invoicePaymentId" IS NOT NULL AND "invoiceRefundId" IS NOT NULL) AND
        NOT ("invoicePaymentId" IS NOT NULL AND "payrollId" IS NOT NULL) AND
        NOT ("invoiceRefundId" IS NOT NULL AND "payrollId" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "StaffPayroll_clinicId_id_key" ON "StaffPayroll"("clinicId", "id");
CREATE UNIQUE INDEX "StaffPayroll_clinicId_staffId_periodStart_key" ON "StaffPayroll"("clinicId", "staffId", "periodStart");
CREATE INDEX "StaffPayroll_clinicId_periodStart_status_idx" ON "StaffPayroll"("clinicId", "periodStart", "status");

CREATE UNIQUE INDEX "FinanceAccount_clinicId_id_key" ON "FinanceAccount"("clinicId", "id");
CREATE UNIQUE INDEX "FinanceAccount_clinicId_name_key" ON "FinanceAccount"("clinicId", "name");
CREATE INDEX "FinanceAccount_clinicId_active_name_idx" ON "FinanceAccount"("clinicId", "active", "name");

CREATE UNIQUE INDEX "FinanceLedgerEntry_clinicId_id_key" ON "FinanceLedgerEntry"("clinicId", "id");
CREATE UNIQUE INDEX "FinanceLedgerEntry_clinicId_invoicePaymentId_key" ON "FinanceLedgerEntry"("clinicId", "invoicePaymentId");
CREATE UNIQUE INDEX "FinanceLedgerEntry_clinicId_invoiceRefundId_key" ON "FinanceLedgerEntry"("clinicId", "invoiceRefundId");
CREATE UNIQUE INDEX "FinanceLedgerEntry_clinicId_payrollId_key" ON "FinanceLedgerEntry"("clinicId", "payrollId");
CREATE INDEX "FinanceLedgerEntry_clinicId_entryDate_status_entryType_idx" ON "FinanceLedgerEntry"("clinicId", "entryDate", "status", "entryType");
CREATE INDEX "FinanceLedgerEntry_clinicId_accountId_entryDate_idx" ON "FinanceLedgerEntry"("clinicId", "accountId", "entryDate");
CREATE INDEX "FinanceLedgerEntry_clinicId_category_entryDate_idx" ON "FinanceLedgerEntry"("clinicId", "category", "entryDate");
CREATE UNIQUE INDEX "InvoicePayment_clinicId_id_key" ON "InvoicePayment"("clinicId", "id");

ALTER TABLE "StaffPayroll"
    ADD CONSTRAINT "StaffPayroll_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffPayroll"
    ADD CONSTRAINT "StaffPayroll_clinicId_staffId_fkey"
    FOREIGN KEY ("clinicId", "staffId") REFERENCES "StaffProfile"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffPayroll"
    ADD CONSTRAINT "StaffPayroll_clinicId_createdById_fkey"
    FOREIGN KEY ("clinicId", "createdById") REFERENCES "User"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceAccount"
    ADD CONSTRAINT "FinanceAccount_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceLedgerEntry"
    ADD CONSTRAINT "FinanceLedgerEntry_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceLedgerEntry"
    ADD CONSTRAINT "FinanceLedgerEntry_clinicId_accountId_fkey"
    FOREIGN KEY ("clinicId", "accountId") REFERENCES "FinanceAccount"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceLedgerEntry"
    ADD CONSTRAINT "FinanceLedgerEntry_clinicId_recordedById_fkey"
    FOREIGN KEY ("clinicId", "recordedById") REFERENCES "User"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceLedgerEntry"
    ADD CONSTRAINT "FinanceLedgerEntry_clinicId_invoicePaymentId_fkey"
    FOREIGN KEY ("clinicId", "invoicePaymentId") REFERENCES "InvoicePayment"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceLedgerEntry"
    ADD CONSTRAINT "FinanceLedgerEntry_clinicId_invoiceRefundId_fkey"
    FOREIGN KEY ("clinicId", "invoiceRefundId") REFERENCES "InvoiceRefund"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceLedgerEntry"
    ADD CONSTRAINT "FinanceLedgerEntry_clinicId_payrollId_fkey"
    FOREIGN KEY ("clinicId", "payrollId") REFERENCES "StaffPayroll"("clinicId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "FinanceAccount" ("id", "clinicId", "name", "accountType", "openingBalance", "active", "createdAt", "updatedAt")
SELECT gen_random_uuid(), "id", 'Clinic receipts', 'CASH'::"FinanceAccountType", 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Clinic"
ON CONFLICT ("clinicId", "name") DO NOTHING;

INSERT INTO "FinanceLedgerEntry" (
    "id", "clinicId", "accountId", "entryType", "category", "status", "amount", "entryDate",
    "description", "reference", "invoicePaymentId", "recordedById", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid(),
    payment."clinicId",
    account."id",
    'INCOME'::"FinanceEntryType",
    CASE WHEN invoice."encounterId" IS NOT NULL THEN 'CONSULTATION' ELSE 'OTHER_INCOME' END::"FinanceEntryCategory",
    'CONFIRMED'::"FinanceEntryStatus",
    payment."amount",
    payment."paidAt"::date,
    LEFT('Invoice receipt ' || payment."receiptNumber", 240),
    payment."receiptNumber",
    payment."id",
    payment."receivedById",
    payment."createdAt",
    payment."createdAt"
FROM "InvoicePayment" payment
JOIN "Invoice" invoice ON invoice."clinicId" = payment."clinicId" AND invoice."id" = payment."invoiceId"
JOIN "FinanceAccount" account ON account."clinicId" = payment."clinicId" AND account."name" = 'Clinic receipts'
ON CONFLICT ("clinicId", "invoicePaymentId") DO NOTHING;

INSERT INTO "FinanceLedgerEntry" (
    "id", "clinicId", "accountId", "entryType", "category", "status", "amount", "entryDate",
    "description", "reference", "invoiceRefundId", "recordedById", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid(),
    refund."clinicId",
    account."id",
    'EXPENSE'::"FinanceEntryType",
    'REFUND'::"FinanceEntryCategory",
    'CONFIRMED'::"FinanceEntryStatus",
    refund."amount",
    refund."refundedAt"::date,
    LEFT('Invoice refund: ' || refund."reason", 240),
    refund."reference",
    refund."id",
    refund."refundedById",
    refund."createdAt",
    refund."createdAt"
FROM "InvoiceRefund" refund
JOIN "FinanceAccount" account ON account."clinicId" = refund."clinicId" AND account."name" = 'Clinic receipts'
WHERE refund."status" = 'COMPLETED'
ON CONFLICT ("clinicId", "invoiceRefundId") DO NOTHING;
