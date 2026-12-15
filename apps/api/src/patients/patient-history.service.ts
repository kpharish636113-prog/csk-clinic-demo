import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Gender, Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import { assignedPatientScope } from './patient-access.utils';
import {
  CreateFamilyHistoryMemberDto,
  CreateMedicalConditionsDto,
  UpdateFamilyHistoryMemberDto,
  UpdateFemaleHistoryDto,
  UpdateMedicalConditionDto,
  UpdatePersonalHistoryDto,
} from './patient-history.dto';

const HISTORY_INCLUDE = {
  medicalConditions: { orderBy: [{ createdAt: 'desc' as const }] },
  familyHistoryMembers: {
    include: { conditions: { orderBy: { createdAt: 'asc' as const } } },
    orderBy: { createdAt: 'desc' as const },
  },
  personalHistory: true,
  femaleHistory: true,
} satisfies Prisma.PatientInclude;

@Injectable()
export class PatientHistoryService {
  constructor(private readonly prisma: PrismaService) {}

  async getHistory(user: AuthenticatedUser, patientId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.findFirst({
        where: { id: patientId, clinicId: user.clinicId, ...assignedPatientScope(user) },
        include: HISTORY_INCLUDE,
      });
      if (!patient) throw new NotFoundException('Patient not found.');

      await this.audit(transaction, user, 'PATIENT_HISTORY_VIEWED', patientId);
      return patient;
    });
  }

  async createMedicalConditions(
    user: AuthenticatedUser,
    patientId: string,
    input: CreateMedicalConditionsDto,
  ) {
    await this.requirePatient(user, patientId);
    this.validateDate(input.diagnosedAt, 'Diagnosis date');
    return this.prisma.$transaction(async (transaction) => {
      const conditions = await Promise.all(
        [...new Set(input.conditions.map((condition) => condition.trim()))].map((condition) =>
          transaction.patientMedicalCondition.create({
            data: {
              clinicId: user.clinicId,
              patientId,
              condition,
              diagnosedAt: input.diagnosedAt ? this.toDate(input.diagnosedAt) : null,
              currentMedication: this.cleanText(input.currentMedication),
              previousTreatment: this.cleanText(input.previousTreatment),
              status: input.status,
              doctorRemarks: this.cleanText(input.doctorRemarks),
            },
          })),
      );
      await this.audit(transaction, user, 'PATIENT_MEDICAL_CONDITIONS_CREATED', patientId, {
        patientId,
        conditionIds: conditions.map((condition) => condition.id),
      });
      return conditions;
    });
  }

  async updateMedicalCondition(
    user: AuthenticatedUser,
    patientId: string,
    conditionId: string,
    input: UpdateMedicalConditionDto,
  ) {
    await this.requirePatient(user, patientId);
    this.validateDate(input.diagnosedAt, 'Diagnosis date');
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.patientMedicalCondition.findFirst({
        where: { id: conditionId, patientId, clinicId: user.clinicId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException('Medical condition not found.');

      const condition = await transaction.patientMedicalCondition.update({
        where: { id: conditionId },
        data: {
          ...(input.condition !== undefined ? { condition: input.condition.trim() } : {}),
          ...(input.diagnosedAt !== undefined
            ? { diagnosedAt: input.diagnosedAt ? this.toDate(input.diagnosedAt) : null }
            : {}),
          ...(input.currentMedication !== undefined
            ? { currentMedication: this.cleanText(input.currentMedication) }
            : {}),
          ...(input.previousTreatment !== undefined
            ? { previousTreatment: this.cleanText(input.previousTreatment) }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.doctorRemarks !== undefined
            ? { doctorRemarks: this.cleanText(input.doctorRemarks) }
            : {}),
        },
      });
      await this.audit(transaction, user, 'PATIENT_MEDICAL_CONDITION_UPDATED', conditionId, {
        patientId,
        fields: Object.keys(input),
      });
      return condition;
    });
  }

  async createFamilyMember(
    user: AuthenticatedUser,
    patientId: string,
    input: CreateFamilyHistoryMemberDto,
  ) {
    await this.requirePatient(user, patientId);
    this.validateRelationship(input.relationship, input.customRelationship);
    return this.prisma.$transaction(async (transaction) => {
      const member = await transaction.familyHistoryMember.create({
        data: {
          clinicId: user.clinicId,
          patientId,
          relationship: input.relationship,
          customRelationship: input.relationship === 'Other'
            ? this.cleanText(input.customRelationship)
            : null,
          ageAtDiagnosis: input.ageAtDiagnosis,
          remarks: this.cleanText(input.remarks),
          conditions: {
            create: [...new Set(input.conditions.map((condition) => condition.trim()))]
              .map((condition) => ({ clinicId: user.clinicId, condition })),
          },
        },
        include: { conditions: true },
      });
      await this.audit(transaction, user, 'PATIENT_FAMILY_HISTORY_CREATED', member.id, {
        patientId,
        conditionCount: member.conditions.length,
      });
      return member;
    });
  }

  async updateFamilyMember(
    user: AuthenticatedUser,
    patientId: string,
    memberId: string,
    input: UpdateFamilyHistoryMemberDto,
  ) {
    await this.requirePatient(user, patientId);
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.familyHistoryMember.findFirst({
        where: { id: memberId, patientId, clinicId: user.clinicId },
        select: { id: true, relationship: true, customRelationship: true },
      });
      if (!existing) throw new NotFoundException('Family history member not found.');
      const relationship = input.relationship ?? existing.relationship;
      const customRelationship = input.customRelationship !== undefined
        ? input.customRelationship
        : existing.customRelationship;
      this.validateRelationship(relationship, customRelationship);

      const member = await transaction.familyHistoryMember.update({
        where: { id: memberId },
        data: {
          ...(input.relationship !== undefined ? { relationship } : {}),
          ...(input.customRelationship !== undefined
            ? { customRelationship: relationship === 'Other'
              ? this.cleanText(input.customRelationship)
              : null }
            : input.relationship && relationship !== 'Other'
              ? { customRelationship: null }
              : {}),
          ...(input.ageAtDiagnosis !== undefined
            ? { ageAtDiagnosis: input.ageAtDiagnosis }
            : {}),
          ...(input.remarks !== undefined ? { remarks: this.cleanText(input.remarks) } : {}),
          ...(input.conditions !== undefined
            ? {
                conditions: {
                  deleteMany: {},
                  create: [...new Set(input.conditions.map((condition) => condition.trim()))]
                    .map((condition) => ({ clinicId: user.clinicId, condition })),
                },
              }
            : {}),
        },
        include: { conditions: true },
      });
      await this.audit(transaction, user, 'PATIENT_FAMILY_HISTORY_UPDATED', memberId, {
        patientId,
        fields: Object.keys(input),
      });
      return member;
    });
  }

  async updatePersonalHistory(
    user: AuthenticatedUser,
    patientId: string,
    input: UpdatePersonalHistoryDto,
  ) {
    await this.requirePatient(user, patientId);
    const data = {
      ...(input.alcohol !== undefined ? { alcohol: input.alcohol } : {}),
      ...(input.alcoholFrequency !== undefined
        ? { alcoholFrequency: this.cleanText(input.alcoholFrequency) }
        : {}),
      ...(input.alcoholQuantity !== undefined
        ? { alcoholQuantity: this.cleanText(input.alcoholQuantity) }
        : {}),
      ...(input.smoking !== undefined ? { smoking: input.smoking } : {}),
      ...(input.smokingDuration !== undefined
        ? { smokingDuration: this.cleanText(input.smokingDuration) }
        : {}),
      ...(input.tobaccoChewing !== undefined
        ? { tobaccoChewing: input.tobaccoChewing }
        : {}),
      ...(input.tobaccoDuration !== undefined
        ? { tobaccoDuration: this.cleanText(input.tobaccoDuration) }
        : {}),
      ...(input.coffeePerDay !== undefined ? { coffeePerDay: input.coffeePerDay } : {}),
      ...(input.teaPerDay !== undefined ? { teaPerDay: input.teaPerDay } : {}),
      ...(input.sleepAdequate !== undefined ? { sleepAdequate: input.sleepAdequate } : {}),
      ...(input.sleepingHours !== undefined ? { sleepingHours: input.sleepingHours } : {}),
      ...(input.otherHabits !== undefined
        ? { otherHabits: this.cleanText(input.otherHabits) }
        : {}),
    };
    return this.prisma.$transaction(async (transaction) => {
      const history = await transaction.patientPersonalHistory.upsert({
        where: { clinicId_patientId: { clinicId: user.clinicId, patientId } },
        create: { ...data, clinicId: user.clinicId, patientId },
        update: data,
      });
      await this.audit(transaction, user, 'PATIENT_PERSONAL_HISTORY_UPDATED', history.id, {
        patientId,
        fields: Object.keys(input),
      });
      return history;
    });
  }

  async updateFemaleHistory(
    user: AuthenticatedUser,
    patientId: string,
    input: UpdateFemaleHistoryDto,
  ) {
    const patient = await this.requirePatient(user, patientId);
    if (patient.gender !== Gender.FEMALE) {
      throw new BadRequestException('Female patient history is available only for female patients.');
    }
    this.validateDate(input.lastMenstrualPeriod, 'Last menstrual period');
    const data = {
      ...(input.menstrualCycle !== undefined ? { menstrualCycle: input.menstrualCycle } : {}),
      ...(input.lastMenstrualPeriod !== undefined
        ? { lastMenstrualPeriod: input.lastMenstrualPeriod
          ? this.toDate(input.lastMenstrualPeriod)
          : null }
        : {}),
      ...(input.cycleDurationDays !== undefined
        ? { cycleDurationDays: input.cycleDurationDays }
        : {}),
      ...(input.menstrualComplaints !== undefined
        ? { menstrualComplaints: this.cleanText(input.menstrualComplaints) }
        : {}),
      ...(input.whiteDischarge !== undefined
        ? { whiteDischarge: input.whiteDischarge }
        : {}),
      ...(input.dischargeDuration !== undefined
        ? { dischargeDuration: this.cleanText(input.dischargeDuration) }
        : {}),
      ...(input.associatedSymptoms !== undefined
        ? { associatedSymptoms: this.cleanText(input.associatedSymptoms) }
        : {}),
      ...(input.doctorRemarks !== undefined
        ? { doctorRemarks: this.cleanText(input.doctorRemarks) }
        : {}),
    };
    return this.prisma.$transaction(async (transaction) => {
      const history = await transaction.patientFemaleHistory.upsert({
        where: { clinicId_patientId: { clinicId: user.clinicId, patientId } },
        create: { clinicId: user.clinicId, patientId, ...data },
        update: data,
      });
      await this.audit(transaction, user, 'PATIENT_FEMALE_HISTORY_UPDATED', history.id, {
        patientId,
        fields: Object.keys(input),
      });
      return history;
    });
  }

  private async requirePatient(user: AuthenticatedUser, patientId: string) {
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, clinicId: user.clinicId, ...assignedPatientScope(user) },
      select: { id: true, gender: true },
    });
    if (!patient) throw new NotFoundException('Patient not found.');
    return patient;
  }

  private validateRelationship(relationship: string, custom?: string | null) {
    if (relationship === 'Other' && !custom?.trim()) {
      throw new BadRequestException('Specify the family relationship when Other is selected.');
    }
  }

  private validateDate(date: string | null | undefined, label: string) {
    if (date && new Date(date).getTime() > Date.now()) {
      throw new BadRequestException(`${label} cannot be in the future.`);
    }
  }

  private toDate(date: string) {
    return new Date(`${date.slice(0, 10)}T00:00:00.000Z`);
  }

  private cleanText(value: string | null | undefined) {
    return typeof value === 'string' ? value.trim() || null : value;
  }

  private async audit(
    transaction: Prisma.TransactionClient,
    user: AuthenticatedUser,
    action: string,
    resourceId: string,
    metadata?: Prisma.InputJsonObject,
  ) {
    await writeAuditLog(transaction, {
      clinicId: user.clinicId,
      userId: user.sub,
      action,
      resource: 'patient_history',
      resourceId,
      metadata,
    });
  }
}
