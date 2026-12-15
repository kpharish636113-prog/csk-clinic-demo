ALTER TABLE "InvoicePayment"
  ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "InvoicePayment_clinicId_invoiceId_idempotencyKey_key"
  ON "InvoicePayment"("clinicId", "invoiceId", "idempotencyKey");
