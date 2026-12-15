import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LabProcedureStatus } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import { CreateLabOrderDto, UpdateLabOrderDto } from './laboratory.dto';

const ALLOWED_TRANSITIONS: Record<LabProcedureStatus, LabProcedureStatus[]> = {
  REQUESTED: [LabProcedureStatus.IN_PROGRESS, LabProcedureStatus.CANCELLED],
  IN_PROGRESS: [LabProcedureStatus.COMPLETED, LabProcedureStatus.CANCELLED],
  COMPLETED: [],
  CANCELLED: [],
};

@Injectable()
export class LaboratoryService {
  constructor(private readonly prisma: PrismaService) {}

  list(user: AuthenticatedUser, encounterId?: string) {
    return this.prisma.labOrder.findMany({
      where: {
        clinicId: user.clinicId,
        ...(encounterId ? { encounterId } : {}),
      },
      include: {
        patient: { select: { id: true, patientCode: true, fullName: true } },
        encounter: { select: { id: true, visitDate: true } },
        confirmedBy: { select: { id: true, email: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async create(user: AuthenticatedUser, input: CreateLabOrderDto) {
    if (!input.name.trim()) throw new BadRequestException('Lab test name is required.');
    return this.prisma.$transaction(async (transaction) => {
      const encounter = await transaction.patientEncounter.findFirst({
        where: {
          id: input.encounterId,
          patientId: input.patientId,
          clinicId: user.clinicId,
        },
        select: { id: true },
      });
      if (!encounter) throw new NotFoundException('Patient visit not found.');

      const order = await transaction.labOrder.create({
        data: {
          clinicId: user.clinicId,
          patientId: input.patientId,
          encounterId: encounter.id,
          name: input.name.trim(),
          instructions: input.instructions?.trim() || null,
          billable: input.billable,
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'LAB_ORDER_CREATED',
        resource: 'lab_order',
        resourceId: order.id,
        metadata: { patientId: input.patientId, encounterId: encounter.id, name: order.name },
      });
      return order;
    });
  }

  async update(user: AuthenticatedUser, id: string, input: UpdateLabOrderDto) {
    if (Object.keys(input).length === 0) {
      throw new BadRequestException('Provide a status, sample status or result to update.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const order = await transaction.labOrder.findFirst({
        where: { id, clinicId: user.clinicId },
        select: { id: true, status: true, billed: true },
      });
      if (!order) throw new NotFoundException('Lab order not found.');

      if (input.status && !ALLOWED_TRANSITIONS[order.status].includes(input.status)) {
        throw new ConflictException(`Cannot move lab order from ${order.status} to ${input.status}.`);
      }
      if (input.status === LabProcedureStatus.COMPLETED && !input.resultText?.trim() && !input.reportFileData) {
        throw new BadRequestException('A completed lab order requires a result or report attachment.');
      }
      if (order.status === LabProcedureStatus.COMPLETED && input.status !== LabProcedureStatus.COMPLETED) {
        throw new ConflictException('A completed lab result cannot be reopened.');
      }

      const completed = input.status === LabProcedureStatus.COMPLETED
        || (order.status === LabProcedureStatus.COMPLETED && input.status === undefined);
      const updated = await transaction.labOrder.update({
        where: { id },
        data: {
          ...(input.status ? { status: input.status } : {}),
          ...(input.sampleStatus ? { sampleStatus: input.sampleStatus } : {}),
          ...(input.resultText !== undefined ? { resultText: input.resultText.trim() || null } : {}),
          ...(input.reportFileName !== undefined ? { reportFileName: input.reportFileName.trim() || null } : {}),
          ...(input.reportFileType !== undefined ? { reportFileType: input.reportFileType.trim() || null } : {}),
          ...(input.reportFileData !== undefined ? { reportFileData: input.reportFileData || null } : {}),
          ...(input.resultText?.trim() || input.reportFileData
            ? { resultEnteredAt: new Date(), confirmedById: user.sub }
            : {}),
          ...(completed && input.status === LabProcedureStatus.COMPLETED
            ? { completedAt: new Date() }
            : {}),
          ...(input.status === LabProcedureStatus.CANCELLED ? { cancelledAt: new Date() } : {}),
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'LAB_ORDER_UPDATED',
        resource: 'lab_order',
        resourceId: id,
        metadata: {
          fromStatus: order.status,
          toStatus: input.status || order.status,
          sampleStatus: input.sampleStatus || null,
          billed: order.billed,
        },
      });
      return updated;
    });
  }
}
