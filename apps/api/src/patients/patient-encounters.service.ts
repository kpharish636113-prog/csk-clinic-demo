import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EncounterStatus, EncounterType, Prisma, QueueTokenStatus, UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import { assignedEncounterScope, assignedPatientScope } from './patient-access.utils';
import { CreatePatientEncounterDto, UpdatePatientEncounterDto } from './patient-encounter.dto';
import { CreatePatientReportDto } from './patient-report.dto';
import { validatePatientReportFile } from './patient-report-file.utils';

@Injectable()
export class PatientEncountersService {
  constructor(private readonly prisma: PrismaService) {}

  async createEncounter(user: AuthenticatedUser, patientId: string, input: CreatePatientEncounterDto) {
    const encounterWriters: UserRole[] = [
      UserRole.SUPER_ADMIN,
      UserRole.CLINIC_OWNER,
      UserRole.CLINIC_ADMIN,
      UserRole.DOCTOR,
    ];
    if (!encounterWriters.includes(user.role)) {
      throw new ForbiddenException('Only a doctor or clinic administrator can create a clinical encounter.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.findFirst({
        where: { id: patientId, clinicId: user.clinicId, ...assignedPatientScope(user) },
        select: { id: true },
      });
      if (!patient) throw new NotFoundException('Patient not found or not assigned to this doctor.');
      if (input.queueTokenId) {
        const linkedEncounter = await transaction.patientEncounter.findFirst({
          where: { clinicId: user.clinicId, queueTokenId: input.queueTokenId },
          select: { id: true },
        });
        if (linkedEncounter) throw new ConflictException('This queue already has an encounter. Update the linked visit instead.');
        const queue = await transaction.queueToken.findFirst({
          where: {
            id: input.queueTokenId,
            clinicId: user.clinicId,
            patientId,
            ...(user.role === UserRole.DOCTOR ? { doctorId: user.sub } : {}),
          },
          select: { id: true },
        });
        if (!queue) throw new NotFoundException('Queue entry not found for this patient.');
      }
      if (input.encounterType === EncounterType.IPD && !input.admittedAt) {
        throw new ConflictException('Record the admission date and time for an IPD encounter.');
      }
      const bmi = input.weightKg && input.heightCm
        ? Number((input.weightKg / ((input.heightCm / 100) ** 2)).toFixed(2))
        : null;
      const encounter = await transaction.patientEncounter.create({
        data: {
          clinicId: user.clinicId,
          patientId,
          createdById: user.sub,
          ...(input.queueTokenId ? { queueTokenId: input.queueTokenId } : {}),
          encounterType: input.encounterType,
          status: input.encounterType === EncounterType.IPD ? EncounterStatus.OPEN : EncounterStatus.CLOSED,
          visitDate: new Date(`${input.visitDate.slice(0, 10)}T00:00:00.000Z`),
          doctorName: input.doctorName.trim(),
          symptoms: input.symptoms?.trim() || null,
          consultationNotes: input.consultationNotes?.trim() || null,
          diagnosis: input.diagnosis?.trim() || null,
          bloodPressure: input.bloodPressure?.trim() || null,
          temperatureC: input.temperatureC ?? null,
          spo2Percent: input.spo2Percent ?? null,
          cbgMgDl: input.cbgMgDl ?? null,
          weightKg: input.weightKg ?? null,
          heightCm: input.heightCm ?? null,
          pulseBpm: input.pulseBpm ?? null,
          bmi,
          knownCase: input.knownCase?.trim() || null,
          investigationAdvice: input.investigationAdvice?.trim() || null,
          referralDetails: input.referralDetails?.trim() || null,
          prescriptions: input.prescriptions?.trim() || null,
          tests: input.tests?.trim() || null,
          followUpDate: input.followUpDate ? new Date(`${input.followUpDate.slice(0, 10)}T00:00:00.000Z`) : null,
          followUpInstructions: input.followUpInstructions?.trim() || null,
          admittedAt: input.admittedAt ? new Date(input.admittedAt) : null,
          ward: input.ward?.trim() || null,
          bed: input.bed?.trim() || null,
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_ENCOUNTER_CREATED',
        resource: 'patient_encounter',
        resourceId: encounter.id,
        metadata: { patientId, encounterType: encounter.encounterType, queueTokenId: input.queueTokenId || null },
      });
      return encounter;
    });
  }

  async updateEncounter(
    user: AuthenticatedUser,
    patientId: string,
    encounterId: string,
    input: UpdatePatientEncounterDto,
  ) {
    const encounterWriters: UserRole[] = [
      UserRole.SUPER_ADMIN,
      UserRole.CLINIC_OWNER,
      UserRole.CLINIC_ADMIN,
      UserRole.DOCTOR,
    ];
    if (!encounterWriters.includes(user.role)) {
      throw new ForbiddenException('Only a doctor or clinic administrator can update a clinical encounter.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.patientEncounter.findFirst({
        where: {
          id: encounterId,
          patientId,
          clinicId: user.clinicId,
          ...assignedEncounterScope(user),
        },
        select: { id: true, status: true, encounterType: true, queueTokenId: true },
      });
      if (!current) throw new NotFoundException('Patient visit not found or not assigned to this doctor.');
      if (current.status === EncounterStatus.CLOSED && user.role === UserRole.DOCTOR) {
        throw new ConflictException('A closed encounter cannot be edited by a doctor.');
      }
      if (input.status === EncounterStatus.OPEN && current.encounterType === EncounterType.OPD) {
        throw new ConflictException('Only an IPD encounter can remain open for admission.');
      }
      if (input.status === EncounterStatus.CLOSED && current.status === EncounterStatus.CLOSED) {
        throw new ConflictException('This encounter is already closed.');
      }
      if (input.status === EncounterStatus.CLOSED && current.queueTokenId) {
        const queue = await transaction.queueToken.findFirst({
          where: { id: current.queueTokenId, clinicId: user.clinicId },
          select: { id: true, status: true, appointmentId: true },
        });
        if (!queue || queue.status !== QueueTokenStatus.IN_CONSULTATION) {
          throw new ConflictException('Start the assigned queue visit before completing its encounter.');
        }
        const changedQueue = await transaction.queueToken.updateMany({
          where: { id: queue.id, clinicId: user.clinicId, status: QueueTokenStatus.IN_CONSULTATION },
          data: { status: QueueTokenStatus.COMPLETED },
        });
        if (changedQueue.count !== 1) {
          throw new ConflictException('Queue entry changed concurrently. Refresh and retry.');
        }
        if (queue.appointmentId) {
          const changedAppointment = await transaction.appointment.updateMany({
            where: {
              id: queue.appointmentId,
              clinicId: user.clinicId,
              status: 'IN_PROGRESS',
            },
            data: { status: 'COMPLETED' },
          });
          if (changedAppointment.count !== 1) {
            throw new ConflictException('Linked appointment changed concurrently. Refresh and retry.');
          }
        }
      }
      const data: Prisma.PatientEncounterUpdateInput = {
        ...(input.status ? { status: input.status } : {}),
        ...(input.doctorName !== undefined ? { doctorName: input.doctorName.trim() } : {}),
        ...(input.visitDate ? { visitDate: new Date(`${input.visitDate.slice(0, 10)}T00:00:00.000Z`) } : {}),
        ...(input.symptoms !== undefined ? { symptoms: input.symptoms.trim() || null } : {}),
        ...(input.consultationNotes !== undefined ? { consultationNotes: input.consultationNotes.trim() || null } : {}),
        ...(input.diagnosis !== undefined ? { diagnosis: input.diagnosis.trim() || null } : {}),
        ...(input.bloodPressure !== undefined ? { bloodPressure: input.bloodPressure.trim() || null } : {}),
        ...(input.temperatureC !== undefined ? { temperatureC: input.temperatureC } : {}),
        ...(input.spo2Percent !== undefined ? { spo2Percent: input.spo2Percent } : {}),
        ...(input.cbgMgDl !== undefined ? { cbgMgDl: input.cbgMgDl } : {}),
        ...(input.weightKg !== undefined ? { weightKg: input.weightKg } : {}),
        ...(input.heightCm !== undefined ? { heightCm: input.heightCm } : {}),
        ...(input.pulseBpm !== undefined ? { pulseBpm: input.pulseBpm } : {}),
        ...(input.knownCase !== undefined ? { knownCase: input.knownCase.trim() || null } : {}),
        ...(input.investigationAdvice !== undefined ? { investigationAdvice: input.investigationAdvice.trim() || null } : {}),
        ...(input.referralDetails !== undefined ? { referralDetails: input.referralDetails.trim() || null } : {}),
        ...(input.prescriptions !== undefined ? { prescriptions: input.prescriptions.trim() || null } : {}),
        ...(input.tests !== undefined ? { tests: input.tests.trim() || null } : {}),
        ...(input.followUpDate !== undefined ? { followUpDate: input.followUpDate ? new Date(`${input.followUpDate.slice(0, 10)}T00:00:00.000Z`) : null } : {}),
        ...(input.followUpInstructions !== undefined ? { followUpInstructions: input.followUpInstructions.trim() || null } : {}),
        ...(input.admittedAt !== undefined ? { admittedAt: input.admittedAt ? new Date(input.admittedAt) : null } : {}),
        ...(input.ward !== undefined ? { ward: input.ward.trim() || null } : {}),
        ...(input.bed !== undefined ? { bed: input.bed.trim() || null } : {}),
        ...(input.status === EncounterStatus.CLOSED && current.encounterType === EncounterType.IPD ? { dischargedAt: new Date() } : {}),
      };
      const updated = await transaction.patientEncounter.update({ where: { id: encounterId }, data });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: input.status === EncounterStatus.CLOSED ? 'PATIENT_ENCOUNTER_COMPLETED' : 'PATIENT_ENCOUNTER_UPDATED',
        resource: 'patient_encounter',
        resourceId: encounterId,
        metadata: { patientId, encounterType: current.encounterType, status: updated.status },
      });
      return updated;
    });
  }

  async list(user: AuthenticatedUser, patientId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.findFirst({
        where: { id: patientId, clinicId: user.clinicId, ...assignedPatientScope(user) },
        select: { id: true },
      });
      if (!patient) throw new NotFoundException('Patient not found.');

      const encounters = await transaction.patientEncounter.findMany({
        where: { clinicId: user.clinicId, patientId },
        orderBy: [{ visitDate: 'desc' }, { createdAt: 'desc' }],
        include: {
          vitalsRecords: { orderBy: { recordedAt: 'desc' } },
          reports: { orderBy: [{ reportDate: 'asc' }, { createdAt: 'asc' }] },
          prescriptionItems: {
            include: { medicine: { select: { id: true, name: true, quantity: true } } },
            orderBy: { createdAt: 'asc' },
          },
          prescriptionVersions: {
            include: {
              medications: {
                include: {
                  dispenses: {
                    include: { dispensedBy: { select: { id: true, email: true, role: true } } },
                    orderBy: { createdAt: 'asc' },
                  },
                  nursingOrders: {
                    include: {
                      administrations: {
                        where: {
                          status: {
                            in: ['ADMINISTERED', 'PARTIALLY_ADMINISTERED'],
                          },
                        },
                        select: { quantity: true },
                      },
                    },
                  },
                },
                orderBy: [{ section: 'asc' }, { createdAt: 'asc' }],
              },
              createdBy: { select: { id: true, email: true, role: true } },
            },
            orderBy: { revision: 'desc' },
          },
        },
      });
      await this.auditHistoryView(transaction, user, patientId, 'encounters', encounters.length);
      return encounters;
    });
  }

  async listPrescriptions(user: AuthenticatedUser) {
    return this.prisma.$transaction(async (transaction) => {
      const encounters = await transaction.patientEncounter.findMany({
        where: {
          clinicId: user.clinicId,
          ...assignedEncounterScope(user),
          OR: [
            { prescriptionItems: { some: {} } },
            { prescriptionVersions: { some: {} } },
          ],
        },
        orderBy: [{ visitDate: 'desc' }, { createdAt: 'desc' }],
        include: {
          patient: {
            select: {
              id: true,
              patientCode: true,
              fullName: true,
              mobile: true,
              dateOfBirth: true,
              gender: true,
            },
          },
          prescriptionItems: {
            include: { medicine: { select: { id: true, name: true, quantity: true } } },
            orderBy: { createdAt: 'asc' },
          },
          prescriptionVersions: {
            include: {
              medications: {
                include: {
                  dispenses: {
                    include: { dispensedBy: { select: { id: true, email: true, role: true } } },
                    orderBy: { createdAt: 'asc' },
                  },
                  nursingOrders: {
                    include: {
                      administrations: {
                        where: {
                          status: {
                            in: ['ADMINISTERED', 'PARTIALLY_ADMINISTERED'],
                          },
                        },
                        select: { quantity: true },
                      },
                    },
                  },
                },
                orderBy: [{ section: 'asc' }, { createdAt: 'asc' }],
              },
              createdBy: { select: { id: true, email: true, role: true } },
            },
            orderBy: { revision: 'desc' },
          },
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'CLINICAL_PRESCRIPTIONS_VIEWED',
        resource: 'clinic',
        resourceId: user.clinicId,
        metadata: { resultCount: encounters.length },
      });
      return encounters;
    });
  }

  async listIntakes(user: AuthenticatedUser, patientId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.findFirst({
        where: { id: patientId, clinicId: user.clinicId, ...assignedPatientScope(user) },
        select: { id: true },
      });
      if (!patient) throw new NotFoundException('Patient not found.');

      const intakes = await transaction.nurseIntake.findMany({
        where: { clinicId: user.clinicId, patientId },
        orderBy: [{ createdAt: 'desc' }],
        include: {
          enteredBy: { select: { email: true } },
          queueToken: {
            select: {
              tokenNumber: true,
              queueDate: true,
              doctor: { select: { email: true } },
            },
          },
        },
      });
      await this.auditHistoryView(transaction, user, patientId, 'archived_intakes', intakes.length);
      return intakes;
    });
  }

  async createReport(
    user: AuthenticatedUser,
    patientId: string,
    encounterId: string,
    input: CreatePatientReportDto,
  ) {
    validatePatientReportFile(input.fileDataUrl, input.fileName, input.mimeType);
    return this.prisma.$transaction(async (transaction) => {
      const encounter = await transaction.patientEncounter.findFirst({
        where: {
          id: encounterId,
          patientId,
          clinicId: user.clinicId,
          ...assignedEncounterScope(user),
        },
        select: { id: true },
      });
      if (!encounter) throw new NotFoundException('Patient visit not found.');

      const reportCount = await transaction.patientReport.count({
        where: { clinicId: user.clinicId, encounterId },
      });
      if (reportCount >= 12) {
        throw new ConflictException('A patient visit can have up to 12 attached reports.');
      }

      const report = await transaction.patientReport.create({
        data: {
          clinicId: user.clinicId,
          encounterId,
          name: input.name.trim(),
          reportDate: input.reportDate ? new Date(`${input.reportDate}T00:00:00.000Z`) : null,
          fileName: input.fileName.trim(),
          mimeType: input.mimeType.trim(),
          fileDataUrl: input.fileDataUrl,
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_REPORT_CREATED',
        resource: 'patient_report',
        resourceId: report.id,
        metadata: { patientId, encounterId, fileName: report.fileName },
      });
      return report;
    });
  }

  private async auditHistoryView(
    transaction: Prisma.TransactionClient,
    user: AuthenticatedUser,
    patientId: string,
    recordType: 'encounters' | 'archived_intakes',
    resultCount: number,
  ) {
    await writeAuditLog(transaction, {
      clinicId: user.clinicId,
      userId: user.sub,
      action: 'CLINICAL_RECORDS_VIEWED',
      resource: 'patient',
      resourceId: patientId,
      metadata: { recordType, resultCount },
    });
  }
}
