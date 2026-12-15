import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { hash } from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import {
  ClinicFormOptionCategory,
  CreateClinicUserDto,
  UpdateClinicFormOptionsDto,
  UpdateClinicSettingsDto,
  UpdateClinicUserDto,
} from './administration.dto';
import { normalizeVitalReferenceRanges } from './vital-reference-ranges.utils';

const DEFAULT_CLINIC_FORM_OPTIONS = [
  ['allergies', 'Penicillin', 'Penicillin'],
  ['allergies', 'Sulfa drugs', 'Sulfa drugs'],
  ['allergies', 'Latex', 'Latex'],
  ['allergies', 'Seasonal', 'Seasonal'],
  ['chronicConditions', 'Diabetes', 'Diabetes'],
  ['chronicConditions', 'Hypertension', 'Hypertension'],
  ['chronicConditions', 'Asthma', 'Asthma'],
  ['chronicConditions', 'Heart disease', 'Heart disease'],
  ['chronicConditions', 'Thyroid condition', 'Thyroid condition'],
  ['familyHistoryConditions', 'Diabetes', 'Diabetes'],
  ['familyHistoryConditions', 'Heart disease', 'Heart disease'],
  ['familyHistoryConditions', 'Hypertension', 'Hypertension'],
  ['familyHistoryConditions', 'Cancer', 'Cancer'],
  ['personalHistory', 'Never smoked', 'Never smoked'],
  ['personalHistory', 'Former smoker', 'Former smoker'],
  ['personalHistory', 'Current smoker', 'Current smoker'],
  ['personalHistory', 'No alcohol', 'No alcohol'],
  ['prescriptionFrequencies', '1-0-0', 'Morning only'],
  ['prescriptionFrequencies', '0-1-0', 'Afternoon only'],
  ['prescriptionFrequencies', '0-0-1', 'Night only'],
  ['prescriptionFrequencies', '1-0-1', 'Morning + Night'],
  ['prescriptionFrequencies', '1-1-0', 'Morning + Afternoon'],
  ['prescriptionFrequencies', '0-1-1', 'Afternoon + Night'],
  ['prescriptionFrequencies', '1-1-1', 'Morning + Afternoon + Night'],
  ['prescriptionFrequencies', '1-1-1-1', 'Morning + Afternoon + Evening + Night'],
  ['prescriptionFrequencies', '1-0-0-1', 'Morning + Night (four-slot schedule)'],
  ['prescriptionFrequencies', '0-0-0-1', 'Night only (four-slot schedule)'],
  ['frequencySuggestions', 'Once daily', 'Once daily'],
  ['frequencySuggestions', 'Twice daily', 'Twice daily'],
  ['frequencySuggestions', 'Three times daily', 'Three times daily'],
  ['frequencySuggestions', 'Four times daily', 'Four times daily'],
  ['prescriptionInstructions', 'Before food', 'Before food'],
  ['prescriptionInstructions', 'After food', 'After food'],
  ['prescriptionInstructions', 'With food', 'With food'],
  ['prescriptionInstructions', 'Any time', 'Any time'],
] as const;

@Injectable()
export class AdministrationService {
  constructor(private readonly prisma: PrismaService) {}

  getSettings(clinicId: string) {
    return this.prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } });
  }

  async getFormOptions(clinicId: string) {
    const optionCount = await this.prisma.clinicFormOption.count({ where: { clinicId } });
    if (!optionCount) {
      await this.prisma.clinicFormOption.createMany({
        data: DEFAULT_CLINIC_FORM_OPTIONS.map(([category, value, label], sortOrder) => ({
          clinicId,
          category,
          value,
          label,
          active: true,
          sortOrder,
        })),
        skipDuplicates: true,
      });
    }
    return this.prisma.clinicFormOption.findMany({
      where: { clinicId },
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async updateFormOptions(user: AuthenticatedUser, clinicId: string, input: UpdateClinicFormOptionsDto) {
    const items = input.items.map((item) => {
      const label = item.label.trim();
      const value = item.value?.trim() || (
        item.category === ClinicFormOptionCategory.PRESCRIPTION_FREQUENCIES ? '' : label
      );
      if (!label || !value) {
        throw new BadRequestException('Enter both a label and a frequency pattern for each option.');
      }
      return { ...item, label, value };
    });
    const ids = items.map((item) => item.id).filter((id): id is string => Boolean(id));
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Each existing form option can only be included once.');
    }

    await this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.clinicFormOption.findMany({ where: { clinicId } });
      const existingById = new Map(existing.map((item) => [item.id, item]));
      for (const id of ids) {
        if (!existingById.has(id)) throw new NotFoundException('A form option was not found in this clinic.');
      }

      const finalItems = new Map(existing.map((item) => [item.id, {
        category: item.category,
        value: item.value,
      }]));
      items.forEach((item, index) => {
        finalItems.set(item.id || `new-${index}`, { category: item.category, value: item.value });
      });
      const uniqueValues = new Set<string>();
      for (const item of finalItems.values()) {
        const key = `${item.category}\u0000${item.value.toLocaleLowerCase()}`;
        if (uniqueValues.has(key)) {
          throw new ConflictException('Form option values must be unique within each list.');
        }
        uniqueValues.add(key);
      }

      for (const item of items) {
        const { id, ...data } = item;
        if (id) {
          await transaction.clinicFormOption.update({ where: { id }, data });
        } else {
          await transaction.clinicFormOption.create({ data: { clinicId, ...data } });
        }
      }

      await writeAuditLog(transaction, {
        clinicId,
        userId: user.sub,
        action: 'CLINIC_FORM_OPTIONS_UPDATED',
        resource: 'clinic_form_options',
        resourceId: clinicId,
        metadata: { itemCount: items.length },
      });
    });

    return this.prisma.clinicFormOption.findMany({
      where: { clinicId },
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async updateSettings(user: AuthenticatedUser, clinicId: string, input: UpdateClinicSettingsDto) {
    if (input.timezone !== undefined) {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: input.timezone });
      } catch {
        throw new BadRequestException('Enter a valid IANA timezone, such as Asia/Kolkata.');
      }
    }
    const vitalReferenceRanges = input.vitalReferenceRanges === undefined
      ? undefined
      : normalizeVitalReferenceRanges(input.vitalReferenceRanges);
    return this.prisma.$transaction(async (transaction) => {
      const clinic = await transaction.clinic.update({
        where: { id: clinicId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone.trim() } : {}),
          ...(input.phone !== undefined ? { phone: input.phone.trim() || null } : {}),
          ...(input.email !== undefined ? { email: input.email.trim().toLowerCase() || null } : {}),
          ...(input.address !== undefined ? { address: input.address.trim() || null } : {}),
          ...(input.practitionerName !== undefined ? { practitionerName: input.practitionerName.trim() || null } : {}),
          ...(input.registrationNumber !== undefined ? { registrationNumber: input.registrationNumber.trim() || null } : {}),
          ...(input.taxId !== undefined ? { taxId: input.taxId.trim() || null } : {}),
          ...(input.currency !== undefined ? { currency: input.currency.trim() } : {}),
          ...(input.invoiceFooter !== undefined ? { invoiceFooter: input.invoiceFooter.trim() || null } : {}),
          ...(vitalReferenceRanges !== undefined
            ? { vitalReferenceRanges: vitalReferenceRanges as Prisma.InputJsonValue }
            : {}),
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'CLINIC_SETTINGS_UPDATED',
        resource: 'clinic',
        resourceId: clinic.id,
        metadata: { fields: Object.keys(input) },
      });
      return clinic;
    });
  }

  async listUsers(clinicId: string) {
    return this.prisma.user.findMany({
      where: { clinicId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, email: true, role: true, active: true, createdAt: true, updatedAt: true },
    });
  }

  async createUser(user: AuthenticatedUser, clinicId: string, input: CreateClinicUserDto) {
    const email = input.email.trim().toLowerCase();
    if (input.role === 'SUPER_ADMIN' || input.role === 'PATIENT' || input.role === 'CUSTOM') {
      throw new ConflictException('This role cannot be created through clinic administration.');
    }
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ConflictException('A user with this email already exists.');
    const passwordHash = await hash(input.password, 12);
    return this.prisma.$transaction(async (transaction) => {
      const created = await transaction.user.create({
        data: {
          clinicId,
          email,
          passwordHash,
          role: input.role,
        },
        select: { id: true, email: true, role: true, active: true, createdAt: true },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'CLINIC_USER_CREATED',
        resource: 'user',
        resourceId: created.id,
        metadata: { role: created.role },
      });
      return created;
    });
  }

  async updateUser(user: AuthenticatedUser, clinicId: string, id: string, input: UpdateClinicUserDto) {
    if (input.role === 'SUPER_ADMIN' || input.role === 'PATIENT' || input.role === 'CUSTOM') {
      throw new ConflictException('This role cannot be assigned through clinic administration.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.user.findFirst({
        where: { id, clinicId },
        select: { id: true, staffProfile: { select: { id: true } } },
      });
      if (!existing) throw new NotFoundException('User not found.');
      if (existing.staffProfile && input.role !== undefined) {
        throw new ConflictException('Update linked staff roles from the Team & Staff profile.');
      }
      const updated = await transaction.user.update({
        where: { id },
        data: {
          ...(input.role !== undefined ? { role: input.role } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
        select: { id: true, email: true, role: true, active: true, updatedAt: true },
      });
      await transaction.refreshSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'CLINIC_USER_UPDATED',
        resource: 'user',
        resourceId: id,
        metadata: {
          ...(input.role !== undefined ? { role: input.role } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
      });
      return updated;
    });
  }
}
