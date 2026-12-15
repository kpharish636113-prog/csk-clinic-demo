import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MedicationAdministrationStatus,
  MedicineStockMovementType,
  NurseIntakeStatus,
  Prisma,
  QueueTokenStatus,
  UserRole,
} from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import { SaveNurseIntakeDto } from './nurse-intake.dto';
import { RecordMedicationAdministrationDto } from './nursing.dto';

@Injectable()
export class NursingService {
  constructor(private readonly prisma: PrismaService) {}

  async getQueueIntake(user: AuthenticatedUser, queueTokenId: string) {
    const queue = await this.prisma.queueToken.findFirst({
      where: {
        id: queueTokenId,
        clinicId: user.clinicId,
        ...(user.role === UserRole.DOCTOR ? { doctorId: user.sub } : {}),
      },
      select: { id: true },
    });
    if (!queue) throw new NotFoundException('Queue entry not found.');
    return this.prisma.nurseIntake.findFirst({
      where: { clinicId: user.clinicId, queueTokenId },
      include: { enteredBy: { select: { id: true, email: true } }, reviewedBy: { select: { id: true, email: true } } },
    });
  }

  async saveQueueIntake(user: AuthenticatedUser, queueTokenId: string, input: SaveNurseIntakeDto) {
    const intakeWriters: UserRole[] = [
      UserRole.NURSE,
      UserRole.CLINIC_OWNER,
      UserRole.CLINIC_ADMIN,
      UserRole.SUPER_ADMIN,
    ];
    if (!intakeWriters.includes(user.role)) {
      throw new ForbiddenException('Only nursing staff or clinic administrators can record intake.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const queue = await transaction.queueToken.findFirst({
        where: {
          id: queueTokenId,
          clinicId: user.clinicId,
          status: { in: [QueueTokenStatus.WAITING, QueueTokenStatus.CALLED] },
        },
        select: { id: true, patientId: true },
      });
      if (!queue) throw new NotFoundException('An active waiting queue entry was not found.');
      const current = await transaction.nurseIntake.findFirst({
        where: { clinicId: user.clinicId, queueTokenId },
        select: { id: true, status: true },
      });
      if (current?.status === NurseIntakeStatus.ACKNOWLEDGED) {
        throw new ConflictException('Doctor-reviewed intake cannot be edited.');
      }
      const data = {
        chiefComplaint: input.chiefComplaint.trim(),
        onset: input.onset?.trim() || null,
        symptoms: input.symptoms?.trim() || null,
        allergyStatus: input.allergyStatus,
        allergyDetails: input.allergyDetails?.trim() || null,
        medicationsReviewed: input.medicationsReviewed,
        medicationNotes: input.medicationNotes?.trim() || null,
        painScore: input.painScore ?? null,
        bloodPressure: input.bloodPressure?.trim() || null,
        temperatureC: input.temperatureC ?? null,
        pulseBpm: input.pulseBpm ?? null,
        spo2Percent: input.spo2Percent ?? null,
        cbgMgDl: input.cbgMgDl ?? null,
        weightKg: input.weightKg ?? null,
        heightCm: input.heightCm ?? null,
        bmi: input.weightKg && input.heightCm
          ? Number((input.weightKg / ((input.heightCm / 100) ** 2)).toFixed(2))
          : null,
        nurseNotes: input.nurseNotes?.trim() || null,
        status: input.status,
        submittedAt: input.status === NurseIntakeStatus.SUBMITTED ? new Date() : null,
      };
      const intake = current
        ? await transaction.nurseIntake.update({
          where: { id: current.id },
          data,
          include: { enteredBy: { select: { id: true, email: true } } },
        })
        : await transaction.nurseIntake.create({
          data: {
            clinicId: user.clinicId,
            queueTokenId,
            patientId: queue.patientId,
            enteredById: user.sub,
            ...data,
          },
          include: { enteredBy: { select: { id: true, email: true } } },
        });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: input.status === NurseIntakeStatus.SUBMITTED ? 'NURSE_INTAKE_SUBMITTED' : 'NURSE_INTAKE_DRAFT_SAVED',
        resource: 'nurse_intake',
        resourceId: intake.id,
        metadata: { queueTokenId, patientId: queue.patientId },
      });
      return intake;
    });
  }

  async acknowledgeQueueIntake(user: AuthenticatedUser, queueTokenId: string) {
    if (user.role !== UserRole.DOCTOR) {
      throw new ForbiddenException('Only the assigned doctor can acknowledge intake.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const intake = await transaction.nurseIntake.findFirst({
        where: {
          clinicId: user.clinicId,
          queueTokenId,
          queueToken: { doctorId: user.sub },
        },
        select: { id: true, status: true },
      });
      if (!intake) throw new NotFoundException('Submitted intake for this doctor queue was not found.');
      if (intake.status === NurseIntakeStatus.ACKNOWLEDGED) return intake;
      if (intake.status !== NurseIntakeStatus.SUBMITTED) {
        throw new ConflictException('Only submitted intake can be acknowledged.');
      }
      const updated = await transaction.nurseIntake.update({
        where: { id: intake.id },
        data: { status: NurseIntakeStatus.ACKNOWLEDGED, reviewedById: user.sub, reviewedAt: new Date() },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'NURSE_INTAKE_ACKNOWLEDGED',
        resource: 'nurse_intake',
        resourceId: intake.id,
        metadata: { queueTokenId },
      });
      return updated;
    });
  }

  async syncEncounterOrders(user: AuthenticatedUser, encounterId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const encounter = await transaction.patientEncounter.findFirst({
        where: { id: encounterId, clinicId: user.clinicId },
        include: {
          patient: { select: { id: true, allergies: true } },
          prescriptionVersions: {
            orderBy: { revision: 'desc' },
            take: 1,
            include: { medications: true },
          },
        },
      });
      if (!encounter) throw new NotFoundException('Patient visit not found.');
      if (user.role === 'DOCTOR' && encounter.createdById !== user.sub) {
        const queue = await transaction.queueToken.findFirst({
          where: { clinicId: user.clinicId, encounter: { id: encounterId }, doctorId: user.sub },
          select: { id: true },
        });
        if (!queue) throw new ForbiddenException('Doctors can only sync orders for their own visits.');
      }

      const latest = encounter.prescriptionVersions[0];
      if (!latest) throw new BadRequestException('Finalize a prescription before syncing nursing orders.');

      const currentMedicationIds = new Set(latest.medications.map((medication) => medication.id));
      const existingOrders = await transaction.nursingOrder.findMany({
        where: { clinicId: user.clinicId, encounterId },
        select: {
          id: true,
          prescriptionMedicationId: true,
          status: true,
          administrations: { select: { id: true }, take: 1 },
        },
      });
      const supersededOrderIds = existingOrders
        .filter((order) =>
          order.prescriptionMedicationId &&
          !currentMedicationIds.has(order.prescriptionMedicationId) &&
          order.status === 'PENDING' &&
          order.administrations.length === 0)
        .map((order) => order.id);
      if (supersededOrderIds.length) {
        await transaction.nursingOrder.updateMany({
          where: { clinicId: user.clinicId, id: { in: supersededOrderIds }, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        });
      }

      for (const medication of latest.medications) {
        const existing = await transaction.nursingOrder.findFirst({
          where: {
            clinicId: user.clinicId,
            encounterId,
            prescriptionMedicationId: medication.id,
          },
          select: { id: true },
        });
        if (existing) continue;
        await transaction.nursingOrder.create({
          data: {
            clinicId: user.clinicId,
            patientId: encounter.patient.id,
            encounterId,
            prescriptionMedicationId: medication.id,
            createdById: user.sub,
            orderType: medication.section,
            medicineName: medication.name,
            dosage: medication.dosage,
            route: medication.route,
            frequency: medication.frequency,
            instructions: medication.instructions,
            allergyWarning: encounter.patient.allergies,
            billableQuantity: medication.quantity ?? 0,
          },
        });
      }

      const investigations = Array.isArray(latest.investigations) ? latest.investigations : [];
      for (const rawInvestigation of investigations) {
        const investigation = rawInvestigation as { name?: unknown; instructions?: unknown };
        const name = typeof investigation.name === 'string' ? investigation.name.trim() : '';
        if (!name) continue;
        const existing = await transaction.labOrder.findFirst({
          where: { clinicId: user.clinicId, encounterId, name },
          select: { id: true },
        });
        if (existing) continue;
        await transaction.labOrder.create({
          data: {
            clinicId: user.clinicId,
            patientId: encounter.patient.id,
            encounterId,
            name,
            instructions: typeof investigation.instructions === 'string'
              ? investigation.instructions
              : null,
          },
        });
      }

      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'NURSING_ORDERS_SYNCED',
        resource: 'patient_encounter',
        resourceId: encounterId,
        metadata: { prescriptionId: latest.id, revision: latest.revision },
      });
      return this.getOrdersInTransaction(transaction, user.clinicId, encounterId);
    });
  }

  async getEncounterOrders(user: AuthenticatedUser, encounterId: string) {
    const encounter = await this.prisma.patientEncounter.findFirst({
      where: { id: encounterId, clinicId: user.clinicId },
      select: { id: true },
    });
    if (!encounter) throw new NotFoundException('Patient visit not found.');
    return this.getOrdersInTransaction(this.prisma, user.clinicId, encounterId);
  }

  private async getOrdersInTransaction(
    db: Prisma.TransactionClient | PrismaService,
    clinicId: string,
    encounterId: string,
  ) {
    return db.nursingOrder.findMany({
      where: { clinicId, encounterId },
      include: {
        prescriptionMedication: {
          include: {
            medicine: { select: { id: true, name: true, quantity: true, sellingPrice: true, active: true } },
            dispenses: { select: { quantity: true } },
          },
        },
        administrations: {
          orderBy: { createdAt: 'desc' },
          include: { administeredBy: { select: { id: true, email: true, role: true } } },
        },
      },
      orderBy: [{ createdAt: 'asc' }],
    });
  }

  async recordAdministration(
    user: AuthenticatedUser,
    orderId: string,
    input: RecordMedicationAdministrationDto,
  ) {
    const exceptionalStatuses = new Set<MedicationAdministrationStatus>([
      MedicationAdministrationStatus.HELD,
      MedicationAdministrationStatus.MISSED,
      MedicationAdministrationStatus.REFUSED,
      MedicationAdministrationStatus.CANCELLED,
    ]);
    if (exceptionalStatuses.has(input.status) && !input.reason?.trim()) {
      throw new BadRequestException(`A reason is required for ${input.status.toLowerCase()} medication status.`);
    }
    const quantity = input.quantity ?? 0;
    if (
      (input.status === MedicationAdministrationStatus.ADMINISTERED ||
        input.status === MedicationAdministrationStatus.PARTIALLY_ADMINISTERED) &&
      quantity < 1
    ) {
      throw new BadRequestException('Administered quantity must be at least 1.');
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const order = await transaction.nursingOrder.findFirst({
          where: { id: orderId, clinicId: user.clinicId },
          include: {
            patient: { select: { id: true, allergies: true } },
            prescriptionMedication: {
              include: {
                medicine: { select: { id: true, name: true, quantity: true, active: true, expiresAt: true } },
                dispenses: { select: { quantity: true } },
                invoiceItems: {
                  where: { invoice: { voidedAt: null } },
                  select: { quantity: true },
                },
              },
            },
            administrations: {
              where: {
                OR: [
                  { idempotencyKey: input.idempotencyKey },
                  { status: { in: [
                    MedicationAdministrationStatus.ADMINISTERED,
                    MedicationAdministrationStatus.PARTIALLY_ADMINISTERED,
                  ] } },
                ],
              },
              select: { id: true, status: true, quantity: true, idempotencyKey: true },
            },
          },
        });
        if (!order) throw new NotFoundException('Nursing order not found.');
        if (order.status === 'CANCELLED') throw new ConflictException('A cancelled nursing order cannot be administered.');
        const duplicate = order.administrations.find((entry) => entry.idempotencyKey === input.idempotencyKey);
        if (duplicate) {
          return duplicate;
        }

        const medication = order.prescriptionMedication;
        const administeredQuantity = order.administrations.reduce((sum, entry) => sum + entry.quantity, 0);
        const dispensedQuantity = medication?.dispenses.reduce((sum, entry) => sum + entry.quantity, 0) || 0;
        const billedQuantity = medication?.invoiceItems.reduce((sum, entry) => sum + entry.quantity, 0) || 0;
        const prescribedQuantity = medication?.quantity ?? null;
        if (prescribedQuantity !== null) {
          const remaining = prescribedQuantity - administeredQuantity - dispensedQuantity - billedQuantity;
          if (quantity > remaining) {
            throw new ConflictException(`Only ${Math.max(0, remaining)} prescribed units remain for ${order.medicineName}.`);
          }
          if (quantity > 0 && order.status === 'COMPLETED') {
            throw new ConflictException('This nursing order is already complete.');
          }
        } else if (quantity > 0 && order.status === 'COMPLETED') {
          throw new ConflictException('This nursing order is already complete.');
        }

        let stockMovementId: string | null = null;
        if (
          quantity > 0 &&
          (input.status === MedicationAdministrationStatus.ADMINISTERED ||
            input.status === MedicationAdministrationStatus.PARTIALLY_ADMINISTERED)
        ) {
          const medicine = medication?.medicine;
          if (medicine && !medicine.active) throw new ConflictException('The prescribed medicine is inactive.');
          if (
            medicine?.expiresAt
            && medicine.expiresAt.toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10)
          ) {
            throw new ConflictException('Expired medicine cannot be administered.');
          }
          if (medicine) {
            const update = await transaction.medicine.updateMany({
              where: {
                id: medicine.id,
                clinicId: user.clinicId,
                active: true,
                quantity: { gte: quantity },
              },
              data: { quantity: { decrement: quantity } },
            });
            if (update.count !== 1) {
              throw new ConflictException(`Insufficient stock for ${medicine.name}.`);
            }
            const movement = await transaction.medicineStockMovement.create({
              data: {
                clinicId: user.clinicId,
                medicineId: medicine.id,
                userId: user.sub,
                type: MedicineStockMovementType.DISPENSED,
                quantityDelta: -quantity,
                quantityBefore: medicine.quantity,
                quantityAfter: medicine.quantity - quantity,
                reason: `Nurse administration for encounter ${order.encounterId}`,
              },
            });
            stockMovementId = movement.id;
          }
        }

        const administeredAt =
          input.status === MedicationAdministrationStatus.ADMINISTERED ||
          input.status === MedicationAdministrationStatus.PARTIALLY_ADMINISTERED
            ? new Date()
            : null;
        const administration = await transaction.medicationAdministration.create({
          data: {
            clinicId: user.clinicId,
            nursingOrderId: orderId,
            administeredById: user.sub,
            status: input.status,
            scheduledAt: order.scheduledAt,
            administeredAt,
            quantity,
            reason: input.reason?.trim() || null,
            notes: input.notes?.trim() || null,
            idempotencyKey: input.idempotencyKey,
            stockMovementId,
          },
        });

        const totalAdministered = administeredQuantity + quantity;
        const orderFulfilled = prescribedQuantity !== null
          ? totalAdministered + dispensedQuantity + billedQuantity >= prescribedQuantity
          : input.status === MedicationAdministrationStatus.ADMINISTERED;
        if (orderFulfilled) {
          await transaction.nursingOrder.update({
            where: { id: orderId },
            data: { status: 'COMPLETED' },
          });
        }

        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'MEDICATION_ADMINISTRATION_RECORDED',
          resource: 'nursing_order',
          resourceId: orderId,
          metadata: {
            encounterId: order.encounterId,
            patientId: order.patientId,
            status: input.status,
            quantity,
            stockMovementId,
            idempotencyKey: input.idempotencyKey,
          },
        });
        return administration;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.prisma.medicationAdministration.findFirst({
          where: { clinicId: user.clinicId, nursingOrderId: orderId, idempotencyKey: input.idempotencyKey },
        });
        if (existing) return existing;
        throw new ConflictException('Duplicate medication administration request.');
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Medication stock or administration changed concurrently.');
      }
      throw error;
    }
  }
}
