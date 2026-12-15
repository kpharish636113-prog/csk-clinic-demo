import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MedicineStockMovementType,
  PrescriptionMedicationSection,
  Prisma,
} from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateConsultationPrescriptionDto,
  DispensePrescriptionMedicationDto,
} from './consultation-prescription.dto';

const HISTORY_INCLUDE = {
  medications: {
    include: {
      dispenses: {
        include: { dispensedBy: { select: { id: true, email: true, role: true } } },
        orderBy: { createdAt: 'asc' },
      },
    },
    orderBy: [{ section: 'asc' }, { createdAt: 'asc' }],
  },
  createdBy: { select: { id: true, email: true, role: true } },
} satisfies Prisma.ConsultationPrescriptionInclude;

@Injectable()
export class ConsultationPrescriptionsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    user: AuthenticatedUser,
    patientId: string,
    input: CreateConsultationPrescriptionDto,
  ) {
    this.validateContent(input);
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const patient = await transaction.patient.findFirst({
          where: { id: patientId, clinicId: user.clinicId },
          select: { id: true },
        });
        if (!patient) throw new NotFoundException('Patient not found.');

        const encounterData = {
          doctorName: input.doctorName.trim(),
          diagnosis: input.diagnosisName?.trim() || null,
          symptoms: input.symptoms?.trim() || null,
          consultationNotes: input.doctorNotes?.trim() || null,
          followUpDate: input.nextVisitDate
            ? new Date(`${input.nextVisitDate}T00:00:00.000Z`)
            : null,
          followUpInstructions: input.followUpInstructions?.trim() || null,
          investigationAdvice: input.investigations?.map((item) => item.name).join(', ') || null,
          referralDetails: input.referral ? JSON.stringify(input.referral) : null,
        };
        let encounterId: string;
        if (input.encounterId) {
          const encounter = await transaction.patientEncounter.findFirst({
            where: {
              id: input.encounterId,
              clinicId: user.clinicId,
              patientId,
              status: 'OPEN',
            },
            select: {
              id: true,
              queueToken: { select: { doctorId: true, status: true } },
            },
          });
          if (!encounter) throw new NotFoundException('Open patient visit not found.');
          if (
            encounter.queueToken &&
            encounter.queueToken.status !== 'IN_CONSULTATION'
          ) {
            throw new ConflictException('The patient must be in consultation before saving a prescription.');
          }
          if (
            encounter.queueToken &&
            user.role === 'DOCTOR' &&
            encounter.queueToken.doctorId !== user.sub
          ) {
            throw new ForbiddenException('Doctors can only prescribe for patients in their own queue.');
          }
          const existingPrescription = await transaction.consultationPrescription.findFirst({
            where: { clinicId: user.clinicId, encounterId: encounter.id },
            select: { id: true },
          });
          if (existingPrescription) {
            throw new ConflictException('This visit already has a prescription. Save a revision instead.');
          }
          await transaction.patientEncounter.update({
            where: { id: encounter.id },
            data: encounterData,
          });
          encounterId = encounter.id;
        } else {
          const encounter = await transaction.patientEncounter.create({
            data: {
              clinicId: user.clinicId,
              patientId,
              createdById: user.sub,
              encounterType: 'OPD',
              visitDate: new Date(`${input.visitDate}T00:00:00.000Z`),
              ...encounterData,
            },
            select: { id: true },
          });
          encounterId = encounter.id;
        }
        const prescription = await this.persistRevision(
          transaction,
          user,
          encounterId,
          patientId,
          input,
          1,
        );
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'CONSULTATION_CREATED',
          resource: 'patient_encounter',
          resourceId: encounterId,
          metadata: { patientId, prescriptionId: prescription.id },
        });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'CONSULTATION_PRESCRIPTION_CREATED',
          resource: 'consultation_prescription',
          resourceId: prescription.id,
          metadata: { patientId, encounterId, revision: 1 },
        });
        return { ...prescription, encounterId };
      });
    } catch (error) {
      this.throwOnRevisionConflict(error);
    }
  }

  async createRevision(
    user: AuthenticatedUser,
    encounterId: string,
    input: CreateConsultationPrescriptionDto,
  ) {
    this.validateContent(input);
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const encounter = await transaction.patientEncounter.findFirst({
          where: { id: encounterId, clinicId: user.clinicId },
          select: {
            id: true,
            patientId: true,
            createdById: true,
            queueToken: { select: { doctorId: true } },
          },
        });
        if (!encounter) throw new NotFoundException('Consultation not found.');
        if (user.role === 'DOCTOR') {
          if (
            encounter.queueToken
              ? encounter.queueToken.doctorId !== user.sub
              : encounter.createdById !== user.sub
          ) {
            throw new ForbiddenException('Doctors can only revise prescriptions for their own consultations.');
          }
        }

        const latest = await transaction.consultationPrescription.findFirst({
          where: { clinicId: user.clinicId, encounterId },
          orderBy: { revision: 'desc' },
          select: { revision: true },
        });
        if (!latest) {
          throw new BadRequestException('This consultation does not have a prescription to revise.');
        }
        const revision = latest.revision + 1;
        const prescription = await this.persistRevision(
          transaction,
          user,
          encounterId,
          encounter.patientId,
          input,
          revision,
        );
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'CONSULTATION_PRESCRIPTION_REVISED',
          resource: 'consultation_prescription',
          resourceId: prescription.id,
          metadata: {
            patientId: encounter.patientId,
            encounterId,
            revision,
            supersedesRevision: latest.revision,
          },
        });
        return prescription;
      });
    } catch (error) {
      this.throwOnRevisionConflict(error);
    }
  }

  async dispense(
    user: AuthenticatedUser,
    medicationId: string,
    input: DispensePrescriptionMedicationDto,
  ) {
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const medication = await transaction.prescriptionMedication.findFirst({
            where: { id: medicationId, clinicId: user.clinicId },
            select: {
              id: true,
              medicineId: true,
              quantity: true,
              name: true,
              prescription: {
                select: { id: true, patientId: true, encounterId: true },
              },
            },
          });
          if (!medication) throw new NotFoundException('Prescription medicine not found.');
          if (!medication.medicineId) {
            throw new BadRequestException('This prescription is not linked to a clinic medicine record.');
          }

          const medicine = await transaction.medicine.findFirst({
            where: { id: medication.medicineId, clinicId: user.clinicId, active: true },
            select: { id: true, name: true, quantity: true, expiresAt: true },
          });
          if (!medicine) throw new NotFoundException('Active clinic medicine not found.');
          if (
            medicine.expiresAt &&
            medicine.expiresAt.toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10)
          ) {
            throw new BadRequestException(`Expired medicine cannot be dispensed: ${medicine.name}.`);
          }
          if (medicine.quantity < input.quantity) {
            throw new ConflictException(`Insufficient stock for ${medicine.name}.`);
          }

          const [previousDispenses, previousInvoices, previousAdministrations] = await Promise.all([
            transaction.prescriptionDispense.aggregate({
              where: { clinicId: user.clinicId, prescriptionMedicationId: medication.id },
              _sum: { quantity: true },
            }),
            transaction.invoiceItem.aggregate({
              where: {
                clinicId: user.clinicId,
                prescriptionMedicationId: medication.id,
                invoice: { voidedAt: null },
              },
              _sum: { quantity: true },
            }),
            transaction.medicationAdministration.aggregate({
              where: {
                clinicId: user.clinicId,
                nursingOrder: { prescriptionMedicationId: medication.id },
                status: { in: ['ADMINISTERED', 'PARTIALLY_ADMINISTERED'] },
              },
              _sum: { quantity: true },
            }),
          ]);
          const fulfilledQuantity =
            (previousDispenses._sum.quantity || 0) +
            (previousInvoices._sum.quantity || 0) +
            (previousAdministrations._sum.quantity || 0);
          if (
            medication.quantity !== null &&
            fulfilledQuantity + input.quantity > medication.quantity
          ) {
            throw new ConflictException(
              `Only ${medication.quantity - fulfilledQuantity} prescribed units remain for ${medication.name}.`,
            );
          }

          const stockUpdate = await transaction.medicine.updateMany({
            where: {
              id: medicine.id,
              clinicId: user.clinicId,
              active: true,
              quantity: { gte: input.quantity },
            },
            data: { quantity: { decrement: input.quantity } },
          });
          if (stockUpdate.count !== 1) {
            throw new ConflictException('Medicine stock changed during dispensing. Refresh and retry.');
          }

          const movement = await transaction.medicineStockMovement.create({
            data: {
              clinicId: user.clinicId,
              medicineId: medicine.id,
              userId: user.sub,
              type: MedicineStockMovementType.DISPENSED,
              quantityDelta: -input.quantity,
              quantityBefore: medicine.quantity,
              quantityAfter: medicine.quantity - input.quantity,
              reason: `Confirmed prescription dispensing for consultation ${medication.prescription.id}`,
            },
          });
          const dispense = await transaction.prescriptionDispense.create({
            data: {
              clinicId: user.clinicId,
              prescriptionMedicationId: medication.id,
              stockMovementId: movement.id,
              dispensedById: user.sub,
              quantity: input.quantity,
            },
            include: { dispensedBy: { select: { id: true, email: true, role: true } } },
          });
          await writeAuditLog(transaction, {
            clinicId: user.clinicId,
            userId: user.sub,
            action: 'PRESCRIPTION_MEDICATION_DISPENSED',
            resource: 'prescription_medication',
            resourceId: medication.id,
            metadata: {
              prescriptionId: medication.prescription.id,
              patientId: medication.prescription.patientId,
              encounterId: medication.prescription.encounterId,
              medicineId: medicine.id,
              quantity: input.quantity,
              stockMovementId: movement.id,
              dispenseId: dispense.id,
            },
          });
          return {
            ...dispense,
            medicineId: medicine.id,
            medicineName: medicine.name,
            stockQuantity: medicine.quantity - input.quantity,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Stock or prescription quantity changed. Refresh and retry.');
      }
      throw error;
    }
  }

  private async persistRevision(
    transaction: Prisma.TransactionClient,
    user: AuthenticatedUser,
    encounterId: string,
    patientId: string,
    input: CreateConsultationPrescriptionDto,
    revision: number,
  ) {
    const ivFluids: Prisma.InputJsonArray = (input.ivFluids || []).map((fluid) => ({
      type: fluid.type,
      quantityMl: fluid.quantityMl,
      flowRate: fluid.flowRate,
      duration: fluid.duration,
      instructions: fluid.instructions || null,
    }));
    const investigations: Prisma.InputJsonArray = (input.investigations || []).map((item) => ({
      category: item.category,
      name: item.name,
      instructions: item.instructions || null,
    }));
    const prescription = await transaction.consultationPrescription.create({
      data: {
        clinicId: user.clinicId,
        patientId,
        encounterId,
        createdById: user.sub,
        revision,
        doctorName: input.doctorName.trim(),
        diagnosisName: input.diagnosisName?.trim() || null,
        symptoms: input.symptoms?.trim() || null,
        clinicalObservations: input.clinicalObservations?.trim() || null,
        doctorNotes: input.doctorNotes?.trim() || null,
        ivFluids,
        nextVisitDate: input.nextVisitDate
          ? new Date(`${input.nextVisitDate}T00:00:00.000Z`)
          : null,
        followUpInstructions: input.followUpInstructions?.trim() || null,
        investigations,
        referral: input.referral
          ? (input.referral as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });

    await this.createMedications(transaction, user.clinicId, prescription.id, input);
    return transaction.consultationPrescription.findUniqueOrThrow({
      where: { id: prescription.id },
      include: HISTORY_INCLUDE,
    });
  }

  private async createMedications(
    transaction: Prisma.TransactionClient,
    clinicId: string,
    prescriptionId: string,
    input: CreateConsultationPrescriptionDto,
  ) {
    const sections = [
      [PrescriptionMedicationSection.INJECTION, input.injections || []],
      [PrescriptionMedicationSection.NEBULIZATION, input.nebulizations || []],
      [PrescriptionMedicationSection.TABLET, input.tablets || []],
    ] as const;
    const selections = sections.flatMap(([section, items]) =>
      items.map((item) => ({ section, item })),
    );
    const medicineIds = [...new Set(
      selections.flatMap(({ item }) => item.medicineId ? [item.medicineId] : []),
    )];
    const medicines = medicineIds.length
      ? await transaction.medicine.findMany({
          where: { clinicId, id: { in: medicineIds }, active: true },
          select: { id: true, name: true, brand: true, manufacturer: true, productSize: true },
        })
      : [];
    const medicineById = new Map(medicines.map((medicine) => [medicine.id, medicine]));
    if (medicines.length !== medicineIds.length) {
      throw new BadRequestException('One or more selected medicines are inactive or not in this clinic.');
    }
    if (selections.some(({ section, item }) =>
      section === PrescriptionMedicationSection.TABLET &&
      (
        item.durationDays === undefined ||
        item.quantity === undefined ||
        !item.foodTiming ||
        !(item.morning || item.afternoon || item.evening || item.night)
      )
    )) {
      throw new BadRequestException('Each tablet prescription requires a time of day, food timing, days, and a total quantity.');
    }
    if (selections.some(({ section, item }) =>
      section === PrescriptionMedicationSection.INJECTION && !item.route
    )) {
      throw new BadRequestException('Select an administration route for each injection.');
    }
    if (selections.some(({ section, item }) =>
      section !== PrescriptionMedicationSection.TABLET &&
      !/^\d+(\.\d+)?\s*(ml)?$/i.test(item.dosage.trim())
    )) {
      throw new BadRequestException('Injection and nebulization dosages must be entered in millilitres.');
    }

    if (!selections.length) return;
    await transaction.prescriptionMedication.createMany({
      data: selections.map(({ section, item }) => {
        const medicine = item.medicineId ? medicineById.get(item.medicineId) : undefined;
        return {
          clinicId,
          prescriptionId,
          medicineId: medicine?.id,
          section,
          name: medicine?.name || item.name!.trim(),
          genericName: medicine?.name || item.genericName?.trim() || null,
          brand: medicine?.brand || item.brand?.trim() || null,
          manufacturer: medicine?.manufacturer || item.manufacturer?.trim() || null,
          strength: medicine?.productSize || item.strength?.trim() || null,
          dosage: section === PrescriptionMedicationSection.TABLET
            ? item.dosage.trim()
            : `${item.dosage.trim().replace(/\s*ml$/i, '')} ml`,
          frequency: item.frequency.trim(),
          route: item.route || null,
          combination: item.combination?.trim() || null,
          morning: item.morning || false,
          afternoon: item.afternoon || false,
          evening: item.evening || false,
          night: item.night || false,
          foodTiming: item.foodTiming || null,
          durationDays: item.durationDays ?? null,
          startFrom: item.startFrom?.trim() || null,
          quantity: item.quantity ?? null,
          instructions: item.instructions?.trim() || null,
        };
      }),
    });
  }

  private validateContent(input: CreateConsultationPrescriptionDto) {
    const hasMedication = [
      input.injections,
      input.nebulizations,
      input.tablets,
    ].some((items) => Boolean(items?.length));
    const hasReferral = Boolean(input.referral && Object.values(input.referral).some((value) => value));
    const hasClinicalContent = [
      input.diagnosisName,
      input.symptoms,
      input.clinicalObservations,
      input.doctorNotes,
      input.followUpInstructions,
    ].some((value) => Boolean(value?.trim()));
    if (
      !hasMedication &&
      !input.ivFluids?.length &&
      !input.investigations?.length &&
      !hasReferral &&
      !hasClinicalContent
    ) {
      throw new BadRequestException('Add a diagnosis, clinical note, medicine, investigation, IV fluid, referral, or follow-up instruction.');
    }
  }

  private throwOnRevisionConflict(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('This prescription changed concurrently. Refresh the history and retry.');
    }
    throw error;
  }
}
