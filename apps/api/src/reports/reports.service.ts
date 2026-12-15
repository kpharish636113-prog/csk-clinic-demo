import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsOverviewQueryDto } from './reports.dto';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(user: AuthenticatedUser, query: ReportsOverviewQueryDto) {
    const from = query.from
      ? new Date(`${query.from.slice(0, 10)}T00:00:00.000Z`)
      : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const to = query.to
      ? new Date(`${query.to.slice(0, 10)}T00:00:00.000Z`)
      : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1));
    if (to <= from) throw new BadRequestException('Report date range is invalid.');

    const dateRange = { gte: from, lt: to };
    const [
      newPatients,
      encounters,
      appointments,
      invoices,
      lowStock,
      pendingLab,
      staffActivity,
    ] = await Promise.all([
      this.prisma.patient.count({
        where: { clinicId: user.clinicId, createdAt: dateRange },
      }),
      this.prisma.patientEncounter.count({
        where: { clinicId: user.clinicId, visitDate: dateRange },
      }),
      this.prisma.appointment.count({
        where: { clinicId: user.clinicId, slot: { startsAt: dateRange } },
      }),
      this.prisma.invoice.findMany({
        where: { clinicId: user.clinicId, invoiceDate: dateRange, voidedAt: null },
        select: {
          total: true,
          payments: { select: { amount: true } },
          refunds: { where: { status: 'COMPLETED' }, select: { amount: true } },
        },
      }),
      this.prisma.medicine.count({
        where: {
          clinicId: user.clinicId,
          active: true,
        },
      }),
      this.prisma.labOrder.count({
        where: { clinicId: user.clinicId, status: { in: ['REQUESTED', 'IN_PROGRESS'] } },
      }),
      this.prisma.auditLog.count({
        where: { clinicId: user.clinicId, createdAt: dateRange },
      }),
    ]);

    let invoiceValue = new Prisma.Decimal(0);
    let collected = new Prisma.Decimal(0);
    let refunded = new Prisma.Decimal(0);
    for (const invoice of invoices) {
      invoiceValue = invoiceValue.plus(invoice.total);
      collected = collected.plus(
        invoice.payments.reduce(
          (sum, payment) => sum.plus(payment.amount),
          new Prisma.Decimal(0),
        ),
      );
      refunded = refunded.plus(
        invoice.refunds.reduce(
          (sum, refund) => sum.plus(refund.amount),
          new Prisma.Decimal(0),
        ),
      );
    }

    const lowStockMedicines = await this.prisma.medicine.findMany({
      where: { clinicId: user.clinicId, active: true },
      select: { quantity: true, reorderLevel: true },
    });
    const lowStockCount = lowStockMedicines.filter(
      (medicine) => medicine.quantity <= medicine.reorderLevel,
    ).length;

    return {
      period: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
      patients: { newRegistrations: newPatients, encounters },
      appointments: { total: appointments },
      billing: {
        invoiceCount: invoices.length,
        invoiceValue: invoiceValue.toFixed(2),
        collected: collected.toFixed(2),
        refunded: refunded.toFixed(2),
        outstanding: invoiceValue.minus(collected).plus(refunded).toFixed(2),
      },
      inventory: { activeMedicines: lowStock, lowStock: lowStockCount },
      laboratory: { pendingOrders: pendingLab },
      staffActivity: { auditEvents: staffActivity },
    };
  }
}
