import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PharmacyOrderStatus, Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePharmacyOrderDto, UpdatePharmacyOrderStatusDto } from './pharmacy-order.dto';

const ORDER_INCLUDE = {
  patient: { select: { id: true, patientCode: true, fullName: true, mobile: true } },
  items: {
    include: { medicine: { select: { id: true, name: true, quantity: true, sellingPrice: true, active: true } } },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.PharmacyOrderInclude;

const ALLOWED_TRANSITIONS: Record<PharmacyOrderStatus, PharmacyOrderStatus[]> = {
  RECEIVED: [PharmacyOrderStatus.CONFIRMED, PharmacyOrderStatus.CANCELLED],
  CONFIRMED: [PharmacyOrderStatus.READY, PharmacyOrderStatus.CANCELLED],
  READY: [PharmacyOrderStatus.COMPLETED, PharmacyOrderStatus.CANCELLED],
  COMPLETED: [],
  CANCELLED: [],
};

@Injectable()
export class PharmacyOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  list(clinicId: string) {
    return this.prisma.pharmacyOrder.findMany({
      where: { clinicId },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(user: AuthenticatedUser, input: CreatePharmacyOrderDto) {
    const medicineIds = input.items.map((item) => item.medicineId);
    if (new Set(medicineIds).size !== medicineIds.length) {
      throw new BadRequestException('A medicine can only appear once on an order.');
    }

    return this.prisma.$transaction(async (transaction) => {
      const [patient, medicines] = await Promise.all([
        transaction.patient.findFirst({
          where: { id: input.patientId, clinicId: user.clinicId, status: 'ACTIVE' },
          select: { id: true },
        }),
        transaction.medicine.findMany({
          where: { id: { in: medicineIds }, clinicId: user.clinicId, active: true },
          select: { id: true, name: true, quantity: true, sellingPrice: true },
        }),
      ]);
      if (!patient) throw new NotFoundException('Active patient not found in this clinic.');
      if (medicines.length !== medicineIds.length) {
        throw new NotFoundException('One or more active medicines were not found in this clinic.');
      }
      const medicinesById = new Map(medicines.map((medicine) => [medicine.id, medicine]));
      for (const line of input.items) {
        const medicine = medicinesById.get(line.medicineId)!;
        if (line.quantity > medicine.quantity) {
          throw new ConflictException(`Only ${medicine.quantity} units of ${medicine.name} are currently in stock.`);
        }
      }
      const total = input.items.reduce((sum, line) => (
        sum.plus(medicinesById.get(line.medicineId)!.sellingPrice.mul(line.quantity))
      ), new Prisma.Decimal(0));
      if (total.greaterThan('9999999999.99')) {
        throw new BadRequestException('Order estimate exceeds the supported amount.');
      }
      const clinic = await transaction.clinic.update({
        where: { id: user.clinicId },
        data: { nextPharmacyOrderNumber: { increment: 1 } },
        select: { nextPharmacyOrderNumber: true },
      });
      const orderNumber = `PH-${String(clinic.nextPharmacyOrderNumber - 1).padStart(6, '0')}`;
      const order = await transaction.pharmacyOrder.create({
        data: {
          clinicId: user.clinicId,
          patientId: patient.id,
          createdById: user.sub,
          orderNumber,
          channel: input.channel,
          notes: input.notes?.trim() || null,
          total,
          items: {
            create: input.items.map((line) => {
              const medicine = medicinesById.get(line.medicineId)!;
              return {
                clinicId: user.clinicId,
                medicineId: medicine.id,
                quantity: line.quantity,
                unitPrice: medicine.sellingPrice,
                lineTotal: medicine.sellingPrice.mul(line.quantity),
              };
            }),
          },
        },
        include: ORDER_INCLUDE,
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PHARMACY_ORDER_CREATED',
        resource: 'pharmacy_order',
        resourceId: order.id,
        metadata: { orderNumber, patientId: patient.id, channel: input.channel },
      });
      return order;
    });
  }

  async updateStatus(user: AuthenticatedUser, id: string, input: UpdatePharmacyOrderStatusDto) {
    return this.prisma.$transaction(async (transaction) => {
      const order = await transaction.pharmacyOrder.findFirst({
        where: { id, clinicId: user.clinicId },
        select: { id: true, orderNumber: true, status: true },
      });
      if (!order) throw new NotFoundException('Pharmacy order not found.');
      if (!ALLOWED_TRANSITIONS[order.status].includes(input.status)) {
        throw new ConflictException(`Cannot move a ${order.status.toLowerCase()} order to ${input.status.toLowerCase()}.`);
      }
      const changed = await transaction.pharmacyOrder.updateMany({
        where: { id, clinicId: user.clinicId, status: order.status },
        data: { status: input.status },
      });
      if (changed.count !== 1) throw new ConflictException('Pharmacy order changed concurrently. Refresh and retry.');
      const updated = await transaction.pharmacyOrder.findUniqueOrThrow({
        where: { id },
        include: ORDER_INCLUDE,
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PHARMACY_ORDER_STATUS_CHANGED',
        resource: 'pharmacy_order',
        resourceId: id,
        metadata: { orderNumber: order.orderNumber, from: order.status, to: input.status },
      });
      return updated;
    });
  }
}
