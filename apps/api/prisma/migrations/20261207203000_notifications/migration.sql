CREATE TYPE "NotificationPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');
CREATE TYPE "NotificationStatus" AS ENUM ('UNREAD', 'READ', 'DISMISSED');

CREATE TABLE "Notification" (
  "id" UUID NOT NULL,
  "clinicId" UUID NOT NULL,
  "userId" UUID,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "priority" "NotificationPriority" NOT NULL DEFAULT 'NORMAL',
  "status" "NotificationStatus" NOT NULL DEFAULT 'UNREAD',
  "resourceType" TEXT,
  "resourceId" TEXT,
  "dedupeKey" TEXT,
  "readAt" TIMESTAMP(3),
  "dismissedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Notification_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Notification_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Notification_clinicId_dedupeKey_key"
  ON "Notification"("clinicId", "dedupeKey");
CREATE INDEX "Notification_clinicId_userId_status_createdAt_idx"
  ON "Notification"("clinicId", "userId", "status", "createdAt");
CREATE INDEX "Notification_clinicId_type_createdAt_idx"
  ON "Notification"("clinicId", "type", "createdAt");
CREATE INDEX "Notification_expiresAt_idx" ON "Notification"("expiresAt");
