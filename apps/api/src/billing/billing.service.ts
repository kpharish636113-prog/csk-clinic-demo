import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ConsumableStockMovementType,
  FinanceEntryCategory,
  FinanceEntryStatus,
  FinanceEntryType,
  MedicationAdministrationStatus,
  MedicineStockMovementType,
  Prisma,
} from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { dateInTimezone, ensureClinicReceiptsAccount } from '../finance/finance.utils';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateClinicServiceDto,
  CreateInvoiceDto,
  CreateInvoicePaymentDto,
  GenerateVisitInvoiceDto,
  ListClinicServicesQueryDto,
  ListInvoicesQueryDto,
  RefundInvoiceDto,
  UpdateClinicServiceDto,
  VoidInvoiceDto,
} from './billing.dto';

const INVOICE_INCLUDE = {
  patient: {
    select: {
      id: true,
      patientCode: true,
      fullName: true,
      mobile: true,
      email: true,
      dateOfBirth: true,
      gender: true,
      address: true,
      bloodGroup: true,
    },
  },
  items: { orderBy: { createdAt: 'asc' as const } },
  payments: { orderBy: { paidAt: 'asc' as const } },
  refunds: { select: { amount: true, status: true } },
} satisfies Prisma.InvoiceInclude;

type InvoiceWithDetails = Prisma.InvoiceGetPayload<{ include: typeof INVOICE_INCLUDE }>;
type BillingTransaction = Prisma.TransactionClient;

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}

  async listServices(user: AuthenticatedUser, query: ListClinicServicesQueryDto) {
    const items = await this.prisma.clinicService.findMany({
      where: {
        clinicId: user.clinicId,
        ...(query.active !== undefined ? { active: query.active } : {}),
      },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
    await this.prisma.$transaction(async (transaction) => {
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'CLINIC_SERVICES_VIEWED',
        resource: 'clinic_service',
        metadata: { resultCount: items.length },
      });
    });
    return items;
  }

  async createService(user: AuthenticatedUser, input: CreateClinicServiceDto) {
    const name = input.name.trim();
    const code = input.code.trim().toUpperCase();
    if (!name || !code) throw new BadRequestException('Service name and code are required.');
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const service = await transaction.clinicService.create({
          data: {
            clinicId: user.clinicId,
            code,
            name,
            price: this.decimal(input.price),
          },
        });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'CLINIC_SERVICE_CREATED',
          resource: 'clinic_service',
          resourceId: service.id,
          metadata: { code, name, price: service.price.toString() },
        });
        return service;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A service with this code already exists.');
      }
      throw error;
    }
  }

  async updateService(user: AuthenticatedUser, id: string, input: UpdateClinicServiceDto) {
    if (!Object.keys(input).length) {
      throw new BadRequestException('Provide a service name, price, or active status to update.');
    }
    if (input.name !== undefined && !input.name.trim()) {
      throw new BadRequestException('Service name cannot be empty.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.clinicService.findFirst({
        where: { id, clinicId: user.clinicId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException('Clinic service not found.');
      const service = await transaction.clinicService.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.price !== undefined ? { price: this.decimal(input.price) } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: input.active === false ? 'CLINIC_SERVICE_DEACTIVATED' : 'CLINIC_SERVICE_UPDATED',
        resource: 'clinic_service',
        resourceId: id,
        metadata: { fields: Object.keys(input) },
      });
      return service;
    });
  }

  async listInvoices(user: AuthenticatedUser, query: ListInvoicesQueryDto) {
    if (query.page < 1 || query.limit < 1 || query.limit > 100) {
      throw new BadRequestException('Page must be positive and limit must be between 1 and 100.');
    }
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from > to) {
      throw new BadRequestException('The invoice date range is invalid.');
    }

    const where: Prisma.InvoiceWhereInput = {
      clinicId: user.clinicId,
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(query.encounterId ? { encounterId: query.encounterId } : {}),
      ...(from || to
        ? { invoiceDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { invoiceNumber: { contains: query.search, mode: 'insensitive' } },
              { patient: { fullName: { contains: query.search, mode: 'insensitive' } } },
              { patient: { patientCode: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    return this.prisma.$transaction(async (transaction) => {
      const [items, total] = await Promise.all([
        transaction.invoice.findMany({
          where,
          include: INVOICE_INCLUDE,
          orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
        transaction.invoice.count({ where }),
      ]);
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'INVOICE_LIST_VIEWED',
        resource: 'invoice',
        metadata: { page: query.page, resultCount: items.length },
      });

      return {
        items: items.map((invoice) => this.withPaymentSummary(invoice)),
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      };
    });
  }

  async getInvoice(user: AuthenticatedUser, id: string) {
    return this.prisma.$transaction(async (transaction) => {
      const invoice = await transaction.invoice.findFirst({
        where: { id, clinicId: user.clinicId },
        include: INVOICE_INCLUDE,
      });
      if (!invoice) {
        throw new NotFoundException('Invoice not found.');
      }
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'INVOICE_VIEWED',
        resource: 'invoice',
        resourceId: id,
      });
      return this.withPaymentSummary(invoice);
    });
  }

  async createInvoice(
    user: AuthenticatedUser,
    input: CreateInvoiceDto,
  ) {
    return this.createInvoiceInternal(user, input);
  }

  private async createInvoiceInternal(
    user: AuthenticatedUser,
    input: CreateInvoiceDto,
    transactionClient?: BillingTransaction,
  ) {
    const invoiceDate = input.invoiceDate ? new Date(input.invoiceDate) : new Date();
    try {
      const create = async (transaction: BillingTransaction) => {
        const patient = await transaction.patient.findFirst({
          where: { id: input.patientId, clinicId: user.clinicId, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!patient) {
          throw new NotFoundException('Active patient not found in this clinic.');
        }
        let resolvedEncounterId = input.encounterId ?? null;
        if (resolvedEncounterId) {
          const encounter = await transaction.patientEncounter.findFirst({
            where: {
              id: resolvedEncounterId,
              clinicId: user.clinicId,
              patientId: patient.id,
            },
            select: { id: true },
          });
          if (!encounter) {
            throw new NotFoundException('Encounter was not found for this patient.');
          }
        }

        const seenMedicines = new Set<string>();
        const seenConsumables = new Set<string>();
        const seenServices = new Set<string>();
        const seenPrescriptionItems = new Set<string>();
        const seenPrescriptionMedications = new Set<string>();
        const seenNursingOrders = new Set<string>();
        const billableItems: {
          medicine: {
            id: string;
            quantity: number;
            name: string;
            sellingPrice: Prisma.Decimal;
            batchNumber: string | null;
            expiresAt: Date | null;
          } | null;
          consumable: {
            id: string;
            quantity: number;
            name: string;
            sellingPrice: Prisma.Decimal;
            batchNumber: string | null;
            expiresAt: Date | null;
          } | null;
          service: { id: string } | null;
          prescription: {
            id: string;
            dosage: string;
            frequency: string;
            durationDays: number;
            instructions: string | null;
            billedQuantity: number;
          } | null;
          prescriptionMedication: {
            id: string;
            dosage: string;
            frequency: string;
            durationDays: number | null;
            instructions: string | null;
          } | null;
          nursingOrder: { id: string; billedQuantity: number } | null;
          name: string;
          quantity: number;
          unitPrice: Prisma.Decimal;
          lineTotal: Prisma.Decimal;
        }[] = [];
        for (const line of input.items) {
          let medicine: (typeof billableItems)[number]['medicine'] = null;
          let consumable: (typeof billableItems)[number]['consumable'] = null;
          let service: (typeof billableItems)[number]['service'] = null;
          let prescription: (typeof billableItems)[number]['prescription'] = null;
          let prescriptionMedication: (typeof billableItems)[number]['prescriptionMedication'] = null;
          let nursingOrder: (typeof billableItems)[number]['nursingOrder'] = null;
          let name = line.name?.trim() || '';
          let unitPrice = this.decimal(line.unitPrice ?? 0);
          let medicineId = line.medicineId;
          const prescriptionSourceCount = [
            line.prescriptionItemId,
            line.prescriptionMedicationId,
            line.nursingOrderId,
          ].filter(Boolean).length;
          if (
            prescriptionSourceCount > 1 ||
            (line.nursingOrderId && (line.serviceId || line.medicineId || line.consumableId)) ||
            (line.serviceId && (line.medicineId || line.consumableId || line.prescriptionItemId || line.prescriptionMedicationId)) ||
            (line.medicineId && line.consumableId)
          ) {
            throw new BadRequestException('Link an invoice line to only one billable source.');
          }
          if (line.nursingOrderId) {
            if (seenNursingOrders.has(line.nursingOrderId)) {
              throw new BadRequestException('Add each nursing order only once per invoice.');
            }
            seenNursingOrders.add(line.nursingOrderId);
            const order = await transaction.nursingOrder.findFirst({
              where: { id: line.nursingOrderId, clinicId: user.clinicId, patientId: patient.id },
              include: {
                prescriptionMedication: {
                  include: { medicine: { select: { id: true, name: true, sellingPrice: true, active: true } } },
                },
                administrations: {
                  where: {
                    status: {
                      in: [
                        MedicationAdministrationStatus.ADMINISTERED,
                        MedicationAdministrationStatus.PARTIALLY_ADMINISTERED,
                      ],
                    },
                  },
                  select: { quantity: true },
                },
              },
            });
            if (!order) throw new NotFoundException('Nursing order was not found for this patient.');
            if (resolvedEncounterId && resolvedEncounterId !== order.encounterId) {
              throw new BadRequestException('Nursing orders must belong to the linked encounter.');
            }
            resolvedEncounterId = order.encounterId;
            const administeredQuantity = order.administrations.reduce((sum, item) => sum + item.quantity, 0);
            const remainingToBill = Math.max(0, administeredQuantity - order.billedQuantity);
            if (line.quantity > remainingToBill) {
              throw new ConflictException(`Only ${remainingToBill} administered units remain unbilled for ${order.medicineName}.`);
            }
            const linkedMedicine = order.prescriptionMedication?.medicine;
            if (linkedMedicine?.active) {
              name = `${order.medicineName} (${order.dosage || 'as prescribed'})`;
              unitPrice = linkedMedicine.sellingPrice;
            } else {
              const clinicService = await transaction.clinicService.findFirst({
                where: {
                  clinicId: user.clinicId,
                  active: true,
                  name: { equals: order.medicineName, mode: 'insensitive' },
                },
                select: { name: true, price: true },
              });
              if (!clinicService) {
                throw new ConflictException(`Set up an active clinic service price for ${order.medicineName} before billing it.`);
              }
              name = clinicService.name;
              unitPrice = clinicService.price;
            }
            nursingOrder = { id: order.id, billedQuantity: order.billedQuantity };
          }
          if (line.prescriptionMedicationId) {
            if (seenPrescriptionMedications.has(line.prescriptionMedicationId)) {
              throw new BadRequestException('Add each prescription medicine only once per invoice.');
            }
            seenPrescriptionMedications.add(line.prescriptionMedicationId);
            const prescribed = await transaction.prescriptionMedication.findFirst({
              where: { id: line.prescriptionMedicationId, clinicId: user.clinicId },
              select: {
                id: true,
                medicineId: true,
                name: true,
                dosage: true,
                frequency: true,
                durationDays: true,
                quantity: true,
                instructions: true,
                prescription: { select: { patientId: true, encounterId: true } },
              },
            });
            if (!prescribed || prescribed.prescription.patientId !== patient.id) {
              throw new NotFoundException('Prescription medicine was not found for this patient.');
            }
            if (resolvedEncounterId && resolvedEncounterId !== prescribed.prescription.encounterId) {
              throw new BadRequestException('All billed prescriptions must belong to the linked encounter.');
            }
            resolvedEncounterId = prescribed.prescription.encounterId;
            if (medicineId && medicineId !== prescribed.medicineId) {
              throw new BadRequestException('Prescription medicine does not match the invoice medicine.');
            }
            medicineId = prescribed.medicineId || undefined;
            const [dispenses, billed, administrations] = await Promise.all([
              transaction.prescriptionDispense.aggregate({
                where: { clinicId: user.clinicId, prescriptionMedicationId: prescribed.id },
                _sum: { quantity: true },
              }),
              transaction.invoiceItem.aggregate({
                where: {
                  clinicId: user.clinicId,
                  prescriptionMedicationId: prescribed.id,
                  invoice: { voidedAt: null },
                },
                _sum: { quantity: true },
              }),
              transaction.medicationAdministration.aggregate({
                where: {
                  clinicId: user.clinicId,
                  nursingOrder: { prescriptionMedicationId: prescribed.id },
                  status: {
                    in: [
                      MedicationAdministrationStatus.ADMINISTERED,
                      MedicationAdministrationStatus.PARTIALLY_ADMINISTERED,
                    ],
                  },
                },
                _sum: { quantity: true },
              }),
            ]);
            const fulfilledQuantity =
              (dispenses._sum.quantity || 0) +
              (billed._sum.quantity || 0) +
              (administrations._sum.quantity || 0);
            if (prescribed.quantity !== null && fulfilledQuantity + line.quantity > prescribed.quantity) {
              throw new ConflictException(
                `Only ${Math.max(0, prescribed.quantity - fulfilledQuantity)} prescribed units remain for ${prescribed.name}.`,
              );
            }
            name = prescribed.name;
            if (!prescribed.medicineId) {
              const clinicService = await transaction.clinicService.findFirst({
                where: {
                  clinicId: user.clinicId,
                  active: true,
                  name: { equals: prescribed.name, mode: 'insensitive' },
                },
                select: { price: true },
              });
              if (!clinicService) {
                throw new ConflictException(`Set up an active clinic service price for ${prescribed.name} before billing it.`);
              }
              unitPrice = clinicService.price;
            }
            prescriptionMedication = {
              id: prescribed.id,
              dosage: prescribed.dosage,
              frequency: prescribed.frequency,
              durationDays: prescribed.durationDays,
              instructions: prescribed.instructions,
              };
            }
            if (line.prescriptionItemId) {
              if (seenPrescriptionItems.has(line.prescriptionItemId)) {
                throw new BadRequestException('Add each prescription item only once per invoice.');
              }
              seenPrescriptionItems.add(line.prescriptionItemId);
              const prescribed = await transaction.prescriptionItem.findFirst({
                where: { id: line.prescriptionItemId, clinicId: user.clinicId },
                select: {
                  id: true,
                  medicineId: true,
                  medicineName: true,
                  dosage: true,
                  frequency: true,
                  durationDays: true,
                  quantity: true,
                  billedQuantity: true,
                  instructions: true,
                  encounter: { select: { id: true, patientId: true } },
                },
              });
              if (!prescribed || prescribed.encounter.patientId !== patient.id) {
                throw new NotFoundException('Prescription item was not found for this patient.');
              }
              if (resolvedEncounterId && resolvedEncounterId !== prescribed.encounter.id) {
                throw new BadRequestException('All billed prescriptions must belong to the linked encounter.');
              }
              resolvedEncounterId = prescribed.encounter.id;
              if (medicineId && medicineId !== prescribed.medicineId) {
                throw new BadRequestException('Prescription medicine does not match the invoice medicine.');
              }
              if (prescribed.billedQuantity + line.quantity > prescribed.quantity) {
                throw new ConflictException(
                  `Only ${prescribed.quantity - prescribed.billedQuantity} prescribed units remain for ${prescribed.medicineName}.`,
                );
              }
              medicineId = prescribed.medicineId;
              prescription = {
                id: prescribed.id,
                dosage: prescribed.dosage,
                frequency: prescribed.frequency,
                durationDays: prescribed.durationDays,
                instructions: prescribed.instructions,
                billedQuantity: prescribed.billedQuantity,
              };
            }
            if (medicineId) {
              if (seenMedicines.has(medicineId)) {
                throw new BadRequestException('Add each medicine only once per invoice.');
              }
              seenMedicines.add(medicineId);
              medicine = await transaction.medicine.findFirst({
                where: { id: medicineId, clinicId: user.clinicId, active: true },
                select: {
                  id: true,
                  name: true,
                  quantity: true,
                  sellingPrice: true,
                  batchNumber: true,
                  expiresAt: true,
                },
              });
              if (!medicine) {
                throw new NotFoundException('An active invoice medicine was not found in this clinic.');
              }
              if (medicine.quantity < line.quantity) {
                throw new ConflictException(`Insufficient stock for ${medicine.name}.`);
              }
              if (
                medicine.expiresAt &&
                medicine.expiresAt.toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10)
              ) {
                throw new BadRequestException(`Expired medicine cannot be billed: ${medicine.name}.`);
              }
              name = medicine.name;
              unitPrice = medicine.sellingPrice;
            }
            if (line.consumableId) {
              if (seenConsumables.has(line.consumableId)) {
                throw new BadRequestException('Add each clinical supply only once per invoice.');
              }
              seenConsumables.add(line.consumableId);
              consumable = await transaction.consumable.findFirst({
                where: { id: line.consumableId, clinicId: user.clinicId, active: true },
                select: {
                  id: true,
                  name: true,
                  quantity: true,
                  sellingPrice: true,
                  batchNumber: true,
                  expiresAt: true,
                },
              });
              if (!consumable) {
                throw new NotFoundException('An active invoice clinical supply was not found in this clinic.');
              }
              if (consumable.quantity < line.quantity) {
                throw new ConflictException(`Insufficient stock for ${consumable.name}.`);
              }
              if (
                consumable.expiresAt &&
                consumable.expiresAt.toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10)
              ) {
                throw new BadRequestException(`Expired clinical supply cannot be billed: ${consumable.name}.`);
              }
              name = consumable.name;
              unitPrice = consumable.sellingPrice;
            }
            if (line.serviceId) {
              if (seenServices.has(line.serviceId)) {
                throw new BadRequestException('Add each clinic service only once per invoice.');
              }
              seenServices.add(line.serviceId);
              const clinicService = await transaction.clinicService.findFirst({
                where: { id: line.serviceId, clinicId: user.clinicId, active: true },
                select: { id: true, name: true, price: true },
              });
              if (!clinicService) {
                throw new NotFoundException('An active clinic service was not found in this clinic.');
              }
              service = { id: clinicService.id };
              name = clinicService.name;
              unitPrice = clinicService.price;
            }
            if (!name && !nursingOrder) {
              throw new BadRequestException('Invoice item name cannot be empty.');
            }
            const lineTotal = unitPrice.mul(line.quantity).toDecimalPlaces(2);
            if (lineTotal.greaterThan('9999999999.99')) {
              throw new BadRequestException('An invoice line total exceeds the supported amount.');
            }
            billableItems.push({
              medicine,
              consumable,
              service,
              prescription,
              prescriptionMedication,
              nursingOrder,
              name,
              quantity: line.quantity,
              unitPrice,
              lineTotal,
            });
          }
          const subtotal = billableItems.reduce(
            (sum, line) => sum.plus(line.lineTotal),
            new Prisma.Decimal(0),
          );
          const amounts = this.calculateTotals(subtotal, input.discount, input.taxRate);

          const clinic = await transaction.clinic.update({
            where: { id: user.clinicId },
            data: { nextInvoiceNumber: { increment: 1 } },
            select: { nextInvoiceNumber: true },
          });
          const serial = clinic.nextInvoiceNumber - 1;
          const invoiceNumber = `CSK-${invoiceDate.getUTCFullYear()}-${String(serial).padStart(6, '0')}`;
          const invoice = await transaction.invoice.create({
            data: {
              clinicId: user.clinicId,
              patientId: patient.id,
              encounterId: resolvedEncounterId,
              createdById: user.sub,
              invoiceNumber,
              invoiceDate,
              subtotal: amounts.subtotal,
              discount: amounts.discount,
              taxRate: amounts.taxRate,
              taxAmount: amounts.taxAmount,
              total: amounts.total,
              template: input.template,
              notes: input.notes?.trim() || null,
            },
          });

          for (const line of billableItems) {
            const { medicine } = line;
            if (medicine) {
              const quantityUpdate = await transaction.medicine.updateMany({
                where: {
                  id: medicine.id,
                  clinicId: user.clinicId,
                  active: true,
                  quantity: { gte: line.quantity },
                },
                data: { quantity: { decrement: line.quantity } },
              });
              if (quantityUpdate.count !== 1) {
                throw new ConflictException(`Insufficient or changed stock for ${line.name}.`);
              }
              await transaction.medicineStockMovement.create({
                data: {
                  clinicId: user.clinicId,
                  medicineId: medicine.id,
                  userId: user.sub,
                  type: MedicineStockMovementType.DISPENSED,
                  quantityDelta: -line.quantity,
                  quantityBefore: medicine.quantity,
                  quantityAfter: medicine.quantity - line.quantity,
                  reason: `Dispensed on invoice ${invoiceNumber}`,
                },
              });
            }

            if (line.consumable) {
              const consumableUpdate = await transaction.consumable.updateMany({
                where: {
                  id: line.consumable.id,
                  clinicId: user.clinicId,
                  active: true,
                  quantity: { gte: line.quantity },
                },
                data: { quantity: { decrement: line.quantity } },
              });
              if (consumableUpdate.count !== 1) {
                throw new ConflictException(`Insufficient or changed stock for ${line.name}.`);
              }
              await transaction.consumableStockMovement.create({
                data: {
                  clinicId: user.clinicId,
                  consumableId: line.consumable.id,
                  userId: user.sub,
                  patientId: patient.id,
                  ...(resolvedEncounterId ? { encounterId: resolvedEncounterId } : {}),
                  invoiceId: invoice.id,
                  type: ConsumableStockMovementType.DISPENSED,
                  quantityDelta: -line.quantity,
                  quantityBefore: line.consumable.quantity,
                  quantityAfter: line.consumable.quantity - line.quantity,
                  reason: `Used for patient care and billed on invoice ${invoiceNumber}`,
                },
              });
            }

            if (line.prescription) {
              const updatedPrescription = await transaction.prescriptionItem.updateMany({
                where: {
                  id: line.prescription.id,
                  clinicId: user.clinicId,
                  billedQuantity: line.prescription.billedQuantity,
                },
                data: { billedQuantity: { increment: line.quantity } },
              });
              if (updatedPrescription.count !== 1) {
                throw new ConflictException('Prescription quantity changed during billing. Refresh and retry.');
              }
            }
            if (line.nursingOrder) {
              const updatedOrder = await transaction.nursingOrder.updateMany({
                where: {
                  id: line.nursingOrder.id,
                  clinicId: user.clinicId,
                  billedQuantity: line.nursingOrder.billedQuantity,
                },
                data: { billedQuantity: { increment: line.quantity } },
              });
              if (updatedOrder.count !== 1) {
                throw new ConflictException('Nursing order billing changed. Refresh and retry.');
              }
            }

            await transaction.invoiceItem.create({
              data: {
                clinicId: user.clinicId,
                invoiceId: invoice.id,
                medicineId: medicine?.id,
                consumableId: line.consumable?.id,
                serviceId: line.service?.id,
                name: line.name,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                lineTotal: line.lineTotal,
                batchNumber: medicine?.batchNumber,
                expiresAt: medicine?.expiresAt,
                prescriptionItemId: line.prescription?.id,
                prescriptionMedicationId: line.prescriptionMedication?.id,
                nursingOrderId: line.nursingOrder?.id,
                prescriptionDosage: line.prescription?.dosage,
                prescriptionFrequency: line.prescription?.frequency,
                prescriptionDurationDays: line.prescription?.durationDays,
                prescriptionInstructions: line.prescription?.instructions,
                ...(line.prescriptionMedication ? {
                  prescriptionDosage: line.prescriptionMedication.dosage,
                  prescriptionFrequency: line.prescriptionMedication.frequency,
                  prescriptionDurationDays: line.prescriptionMedication.durationDays,
                  prescriptionInstructions: line.prescriptionMedication.instructions,
                } : {}),
              },
            });
          }

          if (input.initialPayment) {
            await this.createPayment(transaction, user, invoice, input.initialPayment, invoiceNumber);
          }

          const createdInvoice = await transaction.invoice.findFirstOrThrow({
            where: { id: invoice.id, clinicId: user.clinicId },
            include: INVOICE_INCLUDE,
          });
          await writeAuditLog(transaction, {
            clinicId: user.clinicId,
            userId: user.sub,
            action: 'INVOICE_CREATED',
            resource: 'invoice',
            resourceId: invoice.id,
            metadata: {
              invoiceNumber,
              itemCount: billableItems.length,
              total: amounts.total.toString(),
            },
          });
          return createdInvoice;
      };
      const invoice = transactionClient
        ? await create(transactionClient)
        : await this.prisma.$transaction(create, {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          });
      return this.withPaymentSummary(invoice);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Clinic data changed during invoice creation. Please retry.');
      }
      throw error;
    }
  }

  async previewVisitInvoice(user: AuthenticatedUser, encounterId: string) {
    const encounter = await this.prisma.patientEncounter.findFirst({
      where: { id: encounterId, clinicId: user.clinicId },
      include: {
        patient: { select: { id: true, patientCode: true, fullName: true } },
        nursingOrders: {
          include: {
            administrations: {
              where: {
                status: { in: ['ADMINISTERED', 'PARTIALLY_ADMINISTERED'] },
              },
            },
            prescriptionMedication: {
              include: {
                medicine: { select: { id: true, name: true, sellingPrice: true, active: true } },
              },
            },
          },
        },
        labOrders: { where: { billed: false, billable: true } },
        procedureOrders: { where: { billed: false, billable: true } },
      },
    });
    if (!encounter) throw new NotFoundException('Patient visit not found.');

    const items: {
      source: string;
      name: string;
      quantity: number;
      unitPrice: Prisma.Decimal;
      nursingOrderId?: string;
    }[] = [];
    const unbillable: string[] = [];
    for (const order of encounter.nursingOrders) {
      const administeredQuantity = order.administrations.reduce((sum, record) => sum + record.quantity, 0);
      const quantity = Math.max(0, administeredQuantity - order.billedQuantity);
      if (quantity < 1) continue;
      const medicine = order.prescriptionMedication?.medicine;
      let unitPrice: Prisma.Decimal | null = medicine?.active ? medicine.sellingPrice : null;
      if (!unitPrice) {
        const clinicService = await this.prisma.clinicService.findFirst({
          where: {
            clinicId: user.clinicId,
            active: true,
            name: { equals: order.medicineName, mode: 'insensitive' },
          },
          select: { price: true },
        });
        unitPrice = clinicService?.price ?? null;
      }
      if (!unitPrice) {
        unbillable.push(`${order.medicineName} (configure an active inventory or service price)`);
        continue;
      }
      items.push({
        source: 'MEDICATION_ADMINISTRATION',
        name: `${order.medicineName} (${order.dosage || 'as prescribed'})`,
        quantity,
        unitPrice,
        nursingOrderId: order.id,
      });
    }
    for (const lab of encounter.labOrders) {
      if (lab.status === 'COMPLETED') {
        const service = await this.prisma.clinicService.findFirst({
          where: { clinicId: user.clinicId, active: true, name: { equals: lab.name, mode: 'insensitive' } },
          select: { price: true },
        });
        items.push({
          source: 'LAB_ORDER',
          name: lab.name,
          quantity: 1,
          unitPrice: service?.price ?? new Prisma.Decimal(0),
        });
      }
    }
    for (const procedure of encounter.procedureOrders) {
      if (procedure.status === 'COMPLETED') {
        const service = await this.prisma.clinicService.findFirst({
          where: { clinicId: user.clinicId, active: true, name: { equals: procedure.name, mode: 'insensitive' } },
          select: { price: true },
        });
        items.push({
          source: 'PROCEDURE_ORDER',
          name: procedure.name,
          quantity: 1,
          unitPrice: service?.price ?? new Prisma.Decimal(0),
        });
      }
    }

    const total = items.reduce(
      (sum, item) => sum.plus(item.unitPrice.mul(item.quantity)),
      new Prisma.Decimal(0),
    );
    return {
      patient: encounter.patient,
      encounterId,
      unbillable,
      items: items.map((item) => ({
        source: item.source,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice.toString(),
        lineTotal: item.unitPrice.mul(item.quantity).toString(),
        ...('nursingOrderId' in item ? { nursingOrderId: item.nursingOrderId } : {}),
      })),
      subtotal: total.toString(),
    };
  }

  async generateVisitInvoice(
    user: AuthenticatedUser,
    encounterId: string,
    input: GenerateVisitInvoiceDto,
  ) {
    const preview = await this.previewVisitInvoice(user, encounterId);
    if (preview.items.length === 0) {
      throw new ConflictException('There are no newly administered medicines or completed billable orders for this visit.');
    }
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const invoice = await this.createInvoiceInternal(user, {
          patientId: preview.patient.id,
          encounterId,
          template: input.template,
          discount: input.discount,
          taxRate: input.taxRate,
          notes: input.notes,
          items: preview.items.map((item) => ({
            ...(item.nursingOrderId ? { nursingOrderId: item.nursingOrderId } : { name: item.name }),
            quantity: item.quantity,
            unitPrice: Number(item.unitPrice),
          })),
        }, transaction);

        const expectedLabOrders = preview.items.filter((item) => item.source === 'LAB_ORDER').length;
        const expectedProcedureOrders = preview.items.filter((item) => item.source === 'PROCEDURE_ORDER').length;
        const [labs, procedures] = await Promise.all([
          transaction.labOrder.updateMany({
            where: { clinicId: user.clinicId, encounterId, billed: false, billable: true, status: 'COMPLETED' },
            data: { billed: true },
          }),
          transaction.procedureOrder.updateMany({
            where: { clinicId: user.clinicId, encounterId, billed: false, billable: true, status: 'COMPLETED' },
            data: { billed: true },
          }),
        ]);
        if (labs.count !== expectedLabOrders || procedures.count !== expectedProcedureOrders) {
          throw new ConflictException('Visit orders changed during invoice generation. Refresh and retry.');
        }
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'VISIT_INVOICE_GENERATED',
          resource: 'invoice',
          resourceId: invoice.id,
          metadata: { encounterId, itemCount: preview.items.length },
        });
        return invoice;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Visit billing changed concurrently. Refresh and retry.');
      }
      throw error;
    }
  }

  async receivePayment(user: AuthenticatedUser, invoiceId: string, input: CreateInvoicePaymentDto) {
    try {
      const invoice = await this.prisma.$transaction(
        async (transaction) => {
          const existing = await transaction.invoice.findFirst({
            where: { id: invoiceId, clinicId: user.clinicId },
            include: {
              payments: true,
              refunds: { select: { amount: true, status: true } },
            },
          });
          if (!existing) {
            throw new NotFoundException('Invoice not found.');
          }
          if (existing.voidedAt) {
            throw new ConflictException('A voided invoice cannot receive payment.');
          }
          await this.createPayment(transaction, user, existing, input, existing.invoiceNumber);
          return transaction.invoice.findFirstOrThrow({
            where: { id: invoiceId, clinicId: user.clinicId },
            include: INVOICE_INCLUDE,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return this.withPaymentSummary(invoice);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Payment or invoice balance changed. Refresh and retry.');
      }
      throw error;
    }
  }

  async refundInvoice(user: AuthenticatedUser, invoiceId: string, input: RefundInvoiceDto) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const invoice = await transaction.invoice.findFirst({
          where: { id: invoiceId, clinicId: user.clinicId },
          include: { payments: { select: { amount: true } }, refunds: { select: { amount: true, status: true } } },
        });
        if (!invoice) throw new NotFoundException('Invoice not found.');
        if (invoice.voidedAt) throw new ConflictException('A voided invoice cannot be refunded.');
        const paid = invoice.payments.reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));
        const refunded = invoice.refunds
          .filter((refund) => refund.status === 'COMPLETED')
          .reduce((sum, refund) => sum.plus(refund.amount), new Prisma.Decimal(0));
        const refundable = paid.minus(refunded);
        if (new Prisma.Decimal(input.amount).greaterThan(refundable)) {
          throw new ConflictException(`Only ${refundable.toFixed(2)} is refundable on this invoice.`);
        }
        const refund = await transaction.invoiceRefund.create({
          data: {
            clinicId: user.clinicId,
            invoiceId,
            refundedById: user.sub,
            amount: new Prisma.Decimal(input.amount).toDecimalPlaces(2),
            reason: input.reason.trim(),
            method: input.method,
            reference: input.reference?.trim() || null,
          },
        });
        const [clinic, account] = await Promise.all([
          transaction.clinic.findUnique({ where: { id: user.clinicId }, select: { timezone: true } }),
          ensureClinicReceiptsAccount(transaction, user.clinicId),
        ]);
        if (!clinic) throw new NotFoundException('Clinic not found.');
        await transaction.financeLedgerEntry.create({
          data: {
            clinicId: user.clinicId,
            accountId: account.id,
            entryType: FinanceEntryType.EXPENSE,
            category: FinanceEntryCategory.REFUND,
            status: FinanceEntryStatus.CONFIRMED,
            amount: refund.amount,
            entryDate: dateInTimezone(refund.refundedAt, clinic.timezone),
            description: `Invoice refund: ${refund.reason}`.slice(0, 240),
            reference: refund.reference,
            invoiceRefundId: refund.id,
            recordedById: user.sub,
          },
        });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'INVOICE_REFUND_RECORDED',
          resource: 'invoice',
          resourceId: invoiceId,
          metadata: { refundId: refund.id, amount: input.amount, reason: input.reason.trim() },
        });
        return refund;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Invoice payment or refund changed concurrently.');
      }
      throw error;
    }
  }

  async voidInvoice(user: AuthenticatedUser, invoiceId: string, input: VoidInvoiceDto) {
    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new BadRequestException('Provide a reason of at least 3 characters to void an invoice.');
    }

    try {
      const invoice = await this.prisma.$transaction(
        async (transaction) => {
          const existing = await transaction.invoice.findFirst({
            where: { id: invoiceId, clinicId: user.clinicId },
            include: {
              payments: { select: { amount: true } },
              items: {
                select: {
                  quantity: true,
                  medicineId: true,
                  consumableId: true,
                  prescriptionItemId: true,
                  nursingOrderId: true,
                },
              },
            },
          });
          if (!existing) throw new NotFoundException('Invoice not found.');
          if (existing.voidedAt) throw new ConflictException('This invoice is already voided.');
          if (existing.payments.length > 0) {
            throw new ConflictException('Only invoices with no recorded payments can be voided.');
          }

          const voidedAt = new Date();
          const updated = await transaction.invoice.updateMany({
            where: { id: invoiceId, clinicId: user.clinicId, voidedAt: null },
            data: { voidedAt, voidReason: reason, voidedById: user.sub },
          });
          if (updated.count !== 1) {
            throw new ConflictException('Invoice changed concurrently. Refresh and retry.');
          }

          for (const item of existing.items) {
            if (item.medicineId) {
              const medicine = await transaction.medicine.findFirst({
                where: { id: item.medicineId, clinicId: user.clinicId },
                select: { quantity: true },
              });
              if (!medicine) throw new ConflictException('An invoiced medicine is no longer available for stock reversal.');
              const restored = await transaction.medicine.updateMany({
                where: { id: item.medicineId, clinicId: user.clinicId },
                data: { quantity: { increment: item.quantity } },
              });
              if (restored.count !== 1) {
                throw new ConflictException('Medicine stock changed during invoice reversal. Refresh and retry.');
              }
              await transaction.medicineStockMovement.create({
                data: {
                  clinicId: user.clinicId,
                  medicineId: item.medicineId,
                  userId: user.sub,
                  type: MedicineStockMovementType.ADJUSTED,
                  quantityDelta: item.quantity,
                  quantityBefore: medicine.quantity,
                  quantityAfter: medicine.quantity + item.quantity,
                  reason: `Restored from voided invoice ${existing.invoiceNumber}`,
                },
              });
            }
            if (item.consumableId) {
              const consumable = await transaction.consumable.findFirst({
                where: { id: item.consumableId, clinicId: user.clinicId },
                select: { quantity: true },
              });
              if (!consumable) throw new ConflictException('An invoiced clinical supply is no longer available for stock reversal.');
              const restored = await transaction.consumable.updateMany({
                where: { id: item.consumableId, clinicId: user.clinicId },
                data: { quantity: { increment: item.quantity } },
              });
              if (restored.count !== 1) {
                throw new ConflictException('Clinical supply stock changed during invoice reversal. Refresh and retry.');
              }
              await transaction.consumableStockMovement.create({
                data: {
                  clinicId: user.clinicId,
                  consumableId: item.consumableId,
                  userId: user.sub,
                  patientId: existing.patientId,
                  ...(existing.encounterId ? { encounterId: existing.encounterId } : {}),
                  invoiceId: existing.id,
                  type: ConsumableStockMovementType.ADJUSTED,
                  quantityDelta: item.quantity,
                  quantityBefore: consumable.quantity,
                  quantityAfter: consumable.quantity + item.quantity,
                  reason: `Restored from voided invoice ${existing.invoiceNumber}`,
                },
              });
            }
            if (item.prescriptionItemId) {
              const reversed = await transaction.prescriptionItem.updateMany({
                where: {
                  id: item.prescriptionItemId,
                  clinicId: user.clinicId,
                  billedQuantity: { gte: item.quantity },
                },
                data: { billedQuantity: { decrement: item.quantity } },
              });
              if (reversed.count !== 1) {
                throw new ConflictException('Prescription billing changed during invoice reversal.');
              }
            }
            if (item.nursingOrderId) {
              const reversed = await transaction.nursingOrder.updateMany({
                where: {
                  id: item.nursingOrderId,
                  clinicId: user.clinicId,
                  billedQuantity: { gte: item.quantity },
                },
                data: { billedQuantity: { decrement: item.quantity } },
              });
              if (reversed.count !== 1) {
                throw new ConflictException('Nursing order billing changed during invoice reversal.');
              }
            }
          }

          if (existing.encounterId) {
            const activeInvoices = await transaction.invoice.count({
              where: {
                clinicId: user.clinicId,
                encounterId: existing.encounterId,
                id: { not: existing.id },
                voidedAt: null,
              },
            });
            if (activeInvoices === 0) {
              await Promise.all([
                transaction.labOrder.updateMany({
                  where: { clinicId: user.clinicId, encounterId: existing.encounterId, billed: true },
                  data: { billed: false },
                }),
                transaction.procedureOrder.updateMany({
                  where: { clinicId: user.clinicId, encounterId: existing.encounterId, billed: true },
                  data: { billed: false },
                }),
              ]);
            }
          }

          await writeAuditLog(transaction, {
            clinicId: user.clinicId,
            userId: user.sub,
            action: 'INVOICE_VOIDED',
            resource: 'invoice',
            resourceId: invoiceId,
            metadata: { invoiceNumber: existing.invoiceNumber, reasonRecorded: true },
          });
          return transaction.invoice.findFirstOrThrow({
            where: { id: invoiceId, clinicId: user.clinicId },
            include: INVOICE_INCLUDE,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return this.withPaymentSummary(invoice);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Payment or invoice status changed. Refresh and retry.');
      }
      throw error;
    }
  }

  private calculateTotals(subtotal: Prisma.Decimal, discountValue: number, taxRateValue: number) {
    if (subtotal.greaterThan('9999999999.99')) {
      throw new BadRequestException('Invoice subtotal exceeds the supported amount.');
    }
    const discount = this.decimal(discountValue);
    const taxRate = this.decimal(taxRateValue);
    if (discount.greaterThan(subtotal)) {
      throw new BadRequestException('Discount cannot exceed the invoice subtotal.');
    }
    const taxAmount = subtotal.minus(discount).mul(taxRate).div(100).toDecimalPlaces(2);
    const total = subtotal.minus(discount).plus(taxAmount).toDecimalPlaces(2);
    if (total.greaterThan('9999999999.99')) {
      throw new BadRequestException('Invoice total exceeds the supported amount.');
    }
    return {
      subtotal,
      discount,
      taxRate,
      taxAmount,
      total,
    };
  }

  private async createPayment(
    transaction: BillingTransaction,
    user: AuthenticatedUser,
    invoice: {
      id: string;
      total: Prisma.Decimal;
      encounterId?: string | null;
      voidedAt?: Date | null;
      payments?: { amount: Prisma.Decimal }[];
      refunds?: { amount: Prisma.Decimal; status: string }[];
    },
    input: CreateInvoicePaymentDto,
    invoiceNumber: string,
  ) {
    if (input.idempotencyKey) {
      const existingPayment = await transaction.invoicePayment.findFirst({
        where: {
          clinicId: user.clinicId,
          invoiceId: invoice.id,
          idempotencyKey: input.idempotencyKey,
        },
        include: { receivedBy: { select: { id: true, email: true, role: true } } },
      });
      if (existingPayment) return existingPayment;
    }
    const paid = (invoice.payments || []).reduce(
      (sum, payment) => sum.plus(payment.amount),
      new Prisma.Decimal(0),
    );
    const refunded = (invoice.refunds || [])
      .filter((refund) => refund.status === 'COMPLETED')
      .reduce((sum, refund) => sum.plus(refund.amount), new Prisma.Decimal(0));
    const netPaid = paid.minus(refunded);
    const amount = this.decimal(input.amount);
    if (amount.lessThanOrEqualTo(0)) {
      throw new BadRequestException('Payment amount must be greater than zero.');
    }
    if (netPaid.plus(amount).greaterThan(invoice.total)) {
      throw new BadRequestException(
        `Payment exceeds the outstanding balance of ${invoice.total.minus(netPaid).toFixed(2)}.`,
      );
    }

    const paymentCount = await transaction.invoicePayment.count({
      where: { clinicId: user.clinicId, invoiceId: invoice.id },
    });
    await transaction.invoice.update({
      where: { id: invoice.id },
      data: { updatedAt: new Date() },
    });
    const payment = await transaction.invoicePayment.create({
      data: {
        clinicId: user.clinicId,
        invoiceId: invoice.id,
        receivedById: user.sub,
        receiptNumber: `${invoiceNumber}-R${String(paymentCount + 1).padStart(3, '0')}`,
        amount,
        method: input.method,
        reference: input.reference?.trim() || null,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey.trim() } : {}),
        paidAt: input.paidAt ? new Date(input.paidAt) : new Date(),
      },
    });
    const [clinic, account, pharmacyItemCount] = await Promise.all([
      transaction.clinic.findUnique({ where: { id: user.clinicId }, select: { timezone: true } }),
      ensureClinicReceiptsAccount(transaction, user.clinicId),
      transaction.invoiceItem.count({
        where: {
          clinicId: user.clinicId,
          invoiceId: invoice.id,
          OR: [{ medicineId: { not: null } }, { consumableId: { not: null } }],
        },
      }),
    ]);
    if (!clinic) throw new NotFoundException('Clinic not found.');
    const category = pharmacyItemCount > 0
      ? FinanceEntryCategory.PHARMACY_SALE
      : invoice.encounterId
        ? FinanceEntryCategory.CONSULTATION
        : FinanceEntryCategory.OTHER_INCOME;
    await transaction.financeLedgerEntry.create({
      data: {
        clinicId: user.clinicId,
        accountId: account.id,
        entryType: FinanceEntryType.INCOME,
        category,
        status: FinanceEntryStatus.CONFIRMED,
        amount,
        entryDate: dateInTimezone(payment.paidAt, clinic.timezone),
        description: `Invoice receipt ${payment.receiptNumber}`,
        reference: payment.receiptNumber,
        invoicePaymentId: payment.id,
        recordedById: user.sub,
      },
    });
    await writeAuditLog(transaction, {
      clinicId: user.clinicId,
      userId: user.sub,
      action: 'PAYMENT_RECEIVED',
      resource: 'invoice_payment',
      resourceId: payment.id,
      metadata: {
        invoiceId: invoice.id,
        receiptNumber: payment.receiptNumber,
        amount: payment.amount.toString(),
        method: payment.method,
      },
    });
    return payment;
  }

  private decimal(value: number) {
    return new Prisma.Decimal(String(value));
  }

  private withPaymentSummary<T extends InvoiceWithDetails>(invoice: T) {
    const paid = invoice.payments.reduce(
      (sum, payment) => sum.plus(payment.amount),
      new Prisma.Decimal(0),
    );
    const refunded = (invoice.refunds || [])
      .filter((refund) => refund.status === 'COMPLETED')
      .reduce((sum, refund) => sum.plus(refund.amount), new Prisma.Decimal(0));
    const netPaid = paid.minus(refunded);
    const balance = invoice.voidedAt
      ? new Prisma.Decimal(0)
      : invoice.total.minus(netPaid).toDecimalPlaces(2);
    return {
      ...invoice,
      paid,
      refunded,
      netPaid,
      balance,
      status: invoice.voidedAt
        ? 'VOIDED'
        : balance.isZero()
          ? 'PAID'
          : netPaid.isZero() && refunded.greaterThan(0)
            ? 'REFUNDED'
            : netPaid.isZero()
              ? 'UNPAID'
              : 'PARTIALLY_PAID',
    };
  }
}
