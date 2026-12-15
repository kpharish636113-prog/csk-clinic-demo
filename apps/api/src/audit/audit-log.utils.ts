import { Prisma } from '@prisma/client';

type AuditLogWriter = Pick<Prisma.TransactionClient, 'auditLog'> &
  Partial<Pick<Prisma.TransactionClient, 'auditChangeDetail' | 'staffProfile' | 'user'>>;

interface AuditLogEvent {
  clinicId: string;
  userId: string;
  action: string;
  resource: string;
  resourceId?: string;
  metadata?: Prisma.InputJsonObject;
  module?: string;
  employeeId?: string;
  employeeName?: string;
  result?: 'SUCCESS' | 'FAILURE';
  sessionId?: string;
  ipAddress?: string;
  userAgent?: string;
  changeDetails?: Array<{
    recordType: string;
    recordId: string;
    fieldName: string;
    previousValue?: Prisma.InputJsonValue;
    newValue?: Prisma.InputJsonValue;
    changeReason?: string;
  }>;
}

export async function writeAuditLog(writer: AuditLogWriter, event: AuditLogEvent): Promise<void> {
  let employeeId = event.employeeId;
  let employeeName = event.employeeName;
  if ((!employeeId || !employeeName) && writer.staffProfile && writer.user) {
    const [staffProfile, user] = await Promise.all([
      writer.staffProfile.findFirst({
        where: { clinicId: event.clinicId, loginUserId: event.userId },
        select: { employeeId: true, firstName: true, lastName: true },
      }),
      writer.user.findFirst({
        where: { id: event.userId, clinicId: event.clinicId },
        select: { email: true },
      }),
    ]);
    employeeId = employeeId ?? staffProfile?.employeeId;
    employeeName = employeeName
      ?? ([staffProfile?.firstName, staffProfile?.lastName].filter(Boolean).join(' ').trim() || user?.email);
  }
  const auditLog = await writer.auditLog.create({
    data: {
      clinicId: event.clinicId,
      userId: event.userId,
      action: event.action,
      resource: event.resource,
      ...(event.resourceId ? { resourceId: event.resourceId } : {}),
      ...(event.metadata ? { metadata: event.metadata } : {}),
      ...(event.module ? { module: event.module } : {}),
      ...(employeeId ? { employeeId } : {}),
      ...(employeeName ? { employeeName } : {}),
      result: event.result ?? 'SUCCESS',
      ...(event.sessionId ? { sessionId: event.sessionId } : {}),
      ...(event.ipAddress ? { ipAddress: event.ipAddress } : {}),
      ...(event.userAgent ? { userAgent: event.userAgent } : {}),
    },
  });
  if (event.changeDetails?.length && writer.auditChangeDetail) {
    await writer.auditChangeDetail.createMany({
      data: event.changeDetails.map((detail) => {
        const redactValues = /dataurl|supportingdocumentdata|passwordhash/i.test(detail.fieldName);
        return {
          auditLogId: auditLog.id,
          clinicId: event.clinicId,
          recordType: detail.recordType,
          recordId: detail.recordId,
          fieldName: detail.fieldName,
          ...(detail.previousValue !== undefined
            ? { previousValue: redactValues ? '[REDACTED]' : detail.previousValue as Prisma.InputJsonValue }
            : {}),
          ...(detail.newValue !== undefined
            ? { newValue: redactValues ? '[REDACTED]' : detail.newValue as Prisma.InputJsonValue }
            : {}),
          ...(detail.changeReason ? { changeReason: detail.changeReason } : {}),
        };
      }),
    });
  }
}
