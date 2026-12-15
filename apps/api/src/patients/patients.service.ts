import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConsumableStockMovementType, Gender, Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import { patientCodeFromOrdinal, patientCodeToOrdinal } from './patient-id.utils';
import { assignedPatientScope } from './patient-access.utils';
import {
  CreatePatientDto,
  ListPatientsQueryDto,
  PatientDashboardStatsQueryDto,
  SavePatientDraftDto,
  UpdatePatientDto,
} from './patient.dto';

@Injectable()
export class PatientsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser, query: ListPatientsQueryDto) {
    const where: Prisma.PatientWhereInput = {
      clinicId: user.clinicId,
      ...assignedPatientScope(user),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { fullName: { contains: query.search, mode: 'insensitive' } },
              { patientCode: { contains: query.search, mode: 'insensitive' } },
              { mobile: { contains: query.search } },
              { email: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return this.prisma.$transaction(async (transaction) => {
      const [items, total] = await Promise.all([
        transaction.patient.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.limit,
          take: query.limit,
          select: this.listSelect,
        }),
        transaction.patient.count({ where }),
      ]);
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_LIST_VIEWED',
        resource: 'patient',
        metadata: { page: query.page, resultCount: items.length },
      });

      return {
        items,
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      };
    });
  }

  async dashboardStats(user: AuthenticatedUser, query: PatientDashboardStatsQueryDto) {
    const date = query.date
      ? new Date(`${query.date}T00:00:00.000Z`)
      : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
    const nextDate = new Date(date);
    nextDate.setUTCDate(nextDate.getUTCDate() + 1);
    const monthStart = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
    const nextMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));

    return this.prisma.$transaction(async (transaction) => {
      const [totalPatients, newPatientsThisMonth, seenPatients] = await Promise.all([
        transaction.patient.count({ where: { clinicId: user.clinicId } }),
        transaction.patient.count({
          where: { clinicId: user.clinicId, createdAt: { gte: monthStart, lt: nextMonth } },
        }),
        transaction.patientEncounter.findMany({
          where: { clinicId: user.clinicId, visitDate: { gte: date, lt: nextDate } },
          select: { patientId: true },
          distinct: ['patientId'],
        }),
      ]);
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_DASHBOARD_STATS_VIEWED',
        resource: 'patient',
        metadata: { date: query.date || date.toISOString().slice(0, 10) },
      });

      return {
        totalPatients,
        newPatientsThisMonth,
        patientsSeenToday: seenPatients.length,
      };
    });
  }

  async listConsumableUsages(user: AuthenticatedUser, id: string) {
    return this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.findFirst({
        where: { id, clinicId: user.clinicId, ...assignedPatientScope(user) },
        select: { id: true },
      });
      if (!patient) throw new NotFoundException('Patient not found.');
      const items = await transaction.consumableStockMovement.findMany({
        where: { clinicId: user.clinicId, patientId: id, type: ConsumableStockMovementType.DISPENSED },
        include: {
          consumable: {
            select: { id: true, name: true, category: { select: { name: true } }, unit: true },
          },
          user: { select: { id: true, email: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_CONSUMABLE_USAGE_VIEWED',
        resource: 'patient',
        resourceId: id,
        metadata: { resultCount: items.length },
      });
      return items;
    });
  }

  async getById(user: AuthenticatedUser, id: string) {
    return this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.findFirst({
        where: { id, clinicId: user.clinicId, ...assignedPatientScope(user) },
        include: { registeredBy: { select: { id: true, email: true, role: true } } },
      });
      if (!patient) {
        throw new NotFoundException('Patient not found.');
      }
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_RECORD_VIEWED',
        resource: 'patient',
        resourceId: id,
      });
      return patient;
    });
  }

  async listDrafts(user: AuthenticatedUser) {
    return this.prisma.$transaction(async (transaction) => {
      const drafts = await transaction.patientDraft.findMany({
        where: { clinicId: user.clinicId },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, payload: true, createdAt: true, updatedAt: true },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_DRAFT_LIST_VIEWED',
        resource: 'patient_draft',
        metadata: { resultCount: drafts.length },
      });
      return drafts;
    });
  }

  async createDraft(user: AuthenticatedUser, input: SavePatientDraftDto) {
    const payload = this.cleanDraftPayload(input);
    return this.prisma.$transaction(async (transaction) => {
      const draft = await transaction.patientDraft.create({
        data: { clinicId: user.clinicId, createdById: user.sub, payload },
        select: { id: true, payload: true, createdAt: true, updatedAt: true },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_DRAFT_CREATED',
        resource: 'patient_draft',
        resourceId: draft.id,
      });
      return draft;
    });
  }

  async updateDraft(user: AuthenticatedUser, id: string, input: SavePatientDraftDto) {
    const payload = this.cleanDraftPayload(input);
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.patientDraft.findFirst({
        where: { id, clinicId: user.clinicId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException('Patient draft not found.');

      const draft = await transaction.patientDraft.update({
        where: { id },
        data: { payload },
        select: { id: true, payload: true, createdAt: true, updatedAt: true },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_DRAFT_UPDATED',
        resource: 'patient_draft',
        resourceId: id,
        metadata: { fields: Object.keys(payload) },
      });
      return draft;
    });
  }

  async deleteDraft(user: AuthenticatedUser, id: string) {
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.patientDraft.findFirst({
        where: { id, clinicId: user.clinicId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException('Patient draft not found.');

      await transaction.patientDraft.delete({ where: { id } });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_DRAFT_DELETED',
        resource: 'patient_draft',
        resourceId: id,
      });
      return { id };
    });
  }

  async create(user: AuthenticatedUser, input: CreatePatientDto) {
    this.validatePatientDateOfBirth(input.dateOfBirth);
    return this.prisma.$transaction(async (transaction) => {
      const normalizedMobile = input.mobile.replace(/\D/g, '').slice(-10);
      const duplicateMatches = await transaction.patient.findMany({
        where: {
          clinicId: user.clinicId,
          status: 'ACTIVE',
          OR: [
            { mobile: { contains: normalizedMobile } },
            ...(input.dateOfBirth
              ? [{
                  fullName: { equals: input.fullName.trim(), mode: 'insensitive' as const },
                  dateOfBirth: new Date(input.dateOfBirth),
                }]
              : []),
          ],
        },
        select: { id: true },
        take: 1,
      });
      if (duplicateMatches.length > 0 && input.duplicateConfirmed !== true) {
        throw new ConflictException('A possible duplicate patient exists. Verify the patient record before continuing.');
      }

      const currentSequence = await transaction.patientIdSequence.findUnique({
        where: { clinicId: user.clinicId },
        select: { lastOrdinal: true },
      });
      const existingLastOrdinal = currentSequence?.lastOrdinal
        ?? await this.findHighestExistingPatientOrdinal(transaction, user.clinicId);
      const [sequence] = await transaction.$queryRaw<Array<{ lastOrdinal: bigint }>>(Prisma.sql`
        INSERT INTO "PatientIdSequence" ("clinicId", "lastOrdinal")
        VALUES (${user.clinicId}::uuid, ${existingLastOrdinal + 1n})
        ON CONFLICT ("clinicId") DO UPDATE
        SET "lastOrdinal" = GREATEST("PatientIdSequence"."lastOrdinal", ${existingLastOrdinal}) + 1
        RETURNING "lastOrdinal"
      `);
      if (!sequence) throw new Error('Could not allocate a patient identifier.');
      const patientCode = patientCodeFromOrdinal(sequence.lastOrdinal);
      const patient = await transaction.patient.create({
        data: {
          clinicId: user.clinicId,
          registeredById: user.sub,
          patientCode,
          fullName: input.fullName.trim(),
          dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : null,
          ageAtRegistration: input.dateOfBirth ? null : input.ageAtRegistration ?? null,
          gender: input.gender ?? Gender.UNSPECIFIED,
          mobile: input.mobile.trim(),
          email: input.email?.trim().toLowerCase() || null,
          address: input.address?.trim(),
          city: input.city?.trim() || null,
          state: input.state?.trim() || null,
          postalCode: input.postalCode?.trim() || null,
          relationToAccount: input.relationToAccount?.trim() || null,
          emergencyContact: input.emergencyContact?.trim(),
          emergencyContactName: input.emergencyContactName?.trim() || null,
          emergencyContactRelationship: input.emergencyContactRelationship?.trim() || null,
          emergencyPhone: input.emergencyPhone?.trim() || null,
          occupation: input.occupation?.trim(),
          maritalStatus: input.maritalStatus?.trim(),
          preferredLanguage: input.preferredLanguage?.trim(),
          insuranceProvider: input.insuranceProvider?.trim(),
          insuranceNumber: input.insuranceNumber?.trim(),
          insuranceSumInsured: input.insuranceSumInsured ?? null,
          profilePhotoDataUrl: input.profilePhotoDataUrl || null,
          bloodGroup: input.bloodGroup?.trim(),
          allergies: input.allergies?.trim(),
          medicalHistory: input.medicalHistory?.trim(),
          surgicalHistory: input.surgicalHistory?.trim(),
          familyHistory: input.familyHistory?.trim(),
          personalHistoryText: input.personalHistoryText?.trim(),
          currentMedications: input.currentMedications?.trim(),
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_CREATED',
        resource: 'patient',
        resourceId: patient.id,
      });
      return patient;
    });
  }

  async previewNextPatientCode(user: AuthenticatedUser) {
    return this.prisma.$transaction(async (transaction) => {
      const sequence = await transaction.patientIdSequence.findUnique({
        where: { clinicId: user.clinicId },
        select: { lastOrdinal: true },
      });
      const lastOrdinal = sequence?.lastOrdinal
        ?? await this.findHighestExistingPatientOrdinal(transaction, user.clinicId);
      return { patientCode: patientCodeFromOrdinal(lastOrdinal + 1n) };
    });
  }

  async update(user: AuthenticatedUser, id: string, input: UpdatePatientDto) {
    this.validatePatientDateOfBirth(input.dateOfBirth);
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.patient.findFirst({
        where: { id, clinicId: user.clinicId },
      });
      if (!existing) {
        throw new NotFoundException('Patient not found.');
      }

      const patient = await transaction.patient.update({
        where: { id },
        data: {
          ...(input.fullName !== undefined ? { fullName: input.fullName.trim() } : {}),
          ...(input.dateOfBirth !== undefined
            ? {
                dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : null,
                ageAtRegistration: input.dateOfBirth ? null : input.ageAtRegistration ?? null,
              }
            : {}),
          ...(input.dateOfBirth === undefined && input.ageAtRegistration !== undefined
            ? { ageAtRegistration: existing.dateOfBirth ? null : input.ageAtRegistration }
            : {}),
          ...(input.gender !== undefined ? { gender: input.gender } : {}),
          ...(input.mobile !== undefined ? { mobile: input.mobile.trim() } : {}),
          ...(input.email !== undefined ? { email: input.email?.trim().toLowerCase() || null } : {}),
          ...(input.address !== undefined ? { address: input.address.trim() } : {}),
          ...(input.city !== undefined ? { city: input.city.trim() || null } : {}),
          ...(input.state !== undefined ? { state: input.state.trim() || null } : {}),
          ...(input.postalCode !== undefined ? { postalCode: input.postalCode.trim() || null } : {}),
          ...(input.relationToAccount !== undefined
            ? { relationToAccount: input.relationToAccount.trim() || null }
            : {}),
          ...(input.emergencyContact !== undefined
            ? { emergencyContact: input.emergencyContact.trim() }
            : {}),
          ...(input.emergencyContactName !== undefined
            ? { emergencyContactName: input.emergencyContactName.trim() || null }
            : {}),
          ...(input.emergencyContactRelationship !== undefined
            ? { emergencyContactRelationship: input.emergencyContactRelationship.trim() || null }
            : {}),
          ...(input.emergencyPhone !== undefined
            ? { emergencyPhone: input.emergencyPhone?.trim() || null }
            : {}),
          ...(input.occupation !== undefined ? { occupation: input.occupation.trim() } : {}),
          ...(input.maritalStatus !== undefined ? { maritalStatus: input.maritalStatus.trim() } : {}),
          ...(input.preferredLanguage !== undefined
            ? { preferredLanguage: input.preferredLanguage.trim() }
            : {}),
          ...(input.insuranceProvider !== undefined
            ? { insuranceProvider: input.insuranceProvider.trim() }
            : {}),
          ...(input.insuranceNumber !== undefined
            ? { insuranceNumber: input.insuranceNumber.trim() }
            : {}),
          ...(input.insuranceSumInsured !== undefined
            ? { insuranceSumInsured: input.insuranceSumInsured }
            : {}),
          ...(input.profilePhotoDataUrl !== undefined
            ? { profilePhotoDataUrl: input.profilePhotoDataUrl || null }
            : {}),
          ...(input.bloodGroup !== undefined ? { bloodGroup: input.bloodGroup.trim() } : {}),
          ...(input.allergies !== undefined ? { allergies: input.allergies.trim() } : {}),
          ...(input.medicalHistory !== undefined
            ? { medicalHistory: input.medicalHistory.trim() }
            : {}),
          ...(input.surgicalHistory !== undefined
            ? { surgicalHistory: input.surgicalHistory.trim() }
            : {}),
          ...(input.familyHistory !== undefined
            ? { familyHistory: input.familyHistory.trim() }
            : {}),
          ...(input.personalHistoryText !== undefined
            ? { personalHistoryText: input.personalHistoryText.trim() }
            : {}),
          ...(input.currentMedications !== undefined
            ? { currentMedications: input.currentMedications.trim() }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_UPDATED',
        resource: 'patient',
        resourceId: id,
        metadata: { fields: Object.keys(input) },
        changeDetails: Object.entries(input)
          .filter(([, value]) => value !== undefined)
          .map(([fieldName, value]) => ({
            recordType: 'patient',
            recordId: id,
            fieldName,
            previousValue: existing[fieldName as keyof typeof existing] as unknown as Prisma.InputJsonValue,
            newValue: value as unknown as Prisma.InputJsonValue,
          })),
      });
      return patient;
    });
  }

  private async findHighestExistingPatientOrdinal(
    transaction: Prisma.TransactionClient,
    clinicId: string,
  ): Promise<bigint> {
    const patients = await transaction.patient.findMany({
      where: { clinicId },
      select: { patientCode: true },
    });
    return patients.reduce(
      (highest, patient) => {
        const ordinal = patientCodeToOrdinal(patient.patientCode);
        return ordinal > highest ? ordinal : highest;
      },
      0n,
    );
  }

  private validatePatientDateOfBirth(dateOfBirth?: string | null) {
    if (!dateOfBirth) return;
    const birthDate = new Date(`${dateOfBirth}T00:00:00.000Z`);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (birthDate > today) {
      throw new BadRequestException('Date of birth cannot be in the future.');
    }
  }

  private cleanDraftPayload(input: SavePatientDraftDto): Prisma.InputJsonObject {
    const payload: Record<string, Prisma.InputJsonValue> = {};
    for (const [key, value] of Object.entries(input.payload)) {
      if (value !== undefined) payload[key] = value;
    }
    return payload;
  }

  private readonly listSelect = {
    id: true,
    patientCode: true,
    fullName: true,
    dateOfBirth: true,
    ageAtRegistration: true,
    gender: true,
    mobile: true,
    email: true,
    bloodGroup: true,
    city: true,
    state: true,
    postalCode: true,
    profilePhotoDataUrl: true,
    relationToAccount: true,
    emergencyContact: true,
    emergencyContactName: true,
    emergencyContactRelationship: true,
    emergencyPhone: true,
    insuranceProvider: true,
    insuranceNumber: true,
    insuranceSumInsured: true,
    address: true,
    allergies: true,
    medicalHistory: true,
    personalHistoryText: true,
    currentMedications: true,
    occupation: true,
    maritalStatus: true,
    status: true,
    registeredBy: { select: { id: true, email: true, role: true } },
    createdAt: true,
    updatedAt: true,
    encounters: {
      select: { visitDate: true },
      orderBy: { visitDate: 'desc' },
      take: 1,
    },
  } satisfies Prisma.PatientSelect;
}
