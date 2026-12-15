import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { AuditQueryDto } from './audit.dto';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  private dateStart(value?: string): Date | undefined {
    if (!value) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('The date filter is invalid.');
    return date;
  }

  async list(clinicId: string, query: AuditQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const from = this.dateStart(query.from);
    const to = this.dateStart(query.to);
    const search = query.search?.trim();
    const where: Prisma.AuditLogWhereInput = {
      clinicId,
      ...(query.employeeId ? { employeeId: query.employeeId } : {}),
      ...(query.module ? { module: query.module } : {}),
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
      ...(query.result ? { result: query.result } : {}),
      ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      ...(query.recordId ? { resourceId: query.recordId } : {}),
      ...(query.recordType ? { resource: query.recordType } : {}),
      ...(search
        ? {
            OR: [
              { employeeName: { contains: search, mode: 'insensitive' } },
              { employeeId: { contains: search, mode: 'insensitive' } },
              { resourceId: { contains: search, mode: 'insensitive' } },
              { action: { contains: search, mode: 'insensitive' } },
              { resource: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total, todayCount] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: {
            select: {
              id: true,
              role: true,
              staffProfile: {
                select: { employeeId: true, firstName: true, lastName: true },
              },
            },
          },
          changeDetails: { orderBy: { createdAt: 'asc' } },
          investigationNotes: {
            orderBy: { createdAt: 'desc' },
            take: 5,
            include: { user: { select: { id: true, email: true } } },
          },
        },
      }),
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.count({
        where: {
          clinicId,
          createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
        },
      }),
    ]);

    const failed = await this.prisma.auditLog.count({
      where: { clinicId, result: 'FAILURE', createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } },
    });
    const permissionChanges = await this.prisma.auditLog.count({
      where: {
        clinicId,
        action: { contains: 'PERMISSION', mode: 'insensitive' },
        createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
      },
    });

    return {
      items,
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
      summary: {
        today: todayCount,
        failedToday: failed,
        permissionChangesToday: permissionChanges,
      },
    };
  }

  async detail(clinicId: string, id: string) {
    const item = await this.prisma.auditLog.findFirst({
      where: { id, clinicId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            staffProfile: {
              select: { employeeId: true, firstName: true, lastName: true },
            },
          },
        },
        changeDetails: { orderBy: { createdAt: 'asc' } },
        investigationNotes: {
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { id: true, email: true } } },
        },
      },
    });
    if (!item) throw new NotFoundException('Activity record not found.');
    return item;
  }

  async addInvestigationNote(actor: AuthenticatedUser, clinicId: string, auditLogId: string, note: string) {
    const item = await this.prisma.auditLog.findFirst({ where: { id: auditLogId, clinicId }, select: { id: true } });
    if (!item) throw new NotFoundException('Activity record not found.');
    const created = await this.prisma.auditInvestigationNote.create({
      data: { auditLogId, clinicId, userId: actor.sub, note: note.trim() },
      include: { user: { select: { id: true, email: true } } },
    });
    return created;
  }
}
