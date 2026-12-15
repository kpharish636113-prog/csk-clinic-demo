ALTER TABLE "AppointmentSlot"
ADD COLUMN "queueTokenId" UUID;

ALTER TABLE "AppointmentSlot"
ADD CONSTRAINT "AppointmentSlot_queueTokenId_fkey"
FOREIGN KEY ("queueTokenId") REFERENCES "QueueToken"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
