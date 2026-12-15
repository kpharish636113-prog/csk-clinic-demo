import { Injectable, NotFoundException } from '@nestjs/common';
import { NotificationPriority, Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import { SubmitPatientIntakeDto } from './patient-intake.dto';

@Injectable()
export class PatientIntakeService {
  constructor(private readonly prisma: PrismaService) {}

  async getPublicClinic(clinicId: string) {
    const clinic = await this.prisma.clinic.findUnique({
      where: { id: clinicId },
      select: { name: true },
    });
    if (!clinic) throw new NotFoundException('Clinic registration link is invalid.');
    return clinic;
  }

  async submit(clinicId: string, input: SubmitPatientIntakeDto) {
    return this.prisma.$transaction(async (transaction) => {
      const clinic = await transaction.clinic.findUnique({
        where: { id: clinicId },
        select: { id: true },
      });
      if (!clinic) throw new NotFoundException('Clinic registration link is invalid.');

      const normalizedMobile = input.mobile.replace(/\D/g, '').slice(-10);
      const possibleDuplicate = await transaction.patient.findFirst({
        where: {
          clinicId,
          status: 'ACTIVE',
          mobile: { contains: normalizedMobile },
        },
        select: { id: true },
      });
      const submission = await transaction.patientIntakeSubmission.create({
        data: {
          clinicId,
          fullName: input.fullName.trim(),
          mobile: input.mobile.trim(),
          email: input.email?.trim().toLowerCase() || null,
        },
        select: { id: true, createdAt: true },
      });
      await transaction.notification.create({
        data: {
          clinicId,
          type: possibleDuplicate ? 'POSSIBLE_DUPLICATE_PATIENT_INTAKE' : 'PATIENT_INTAKE_SUBMITTED',
          title: possibleDuplicate
            ? 'Pre-registration may match an existing patient'
            : 'New patient pre-registration',
          message: possibleDuplicate
            ? 'Review the submitted contact details against existing patient records before continuing.'
            : 'A patient submitted contact details. Review them before creating a patient record.',
          priority: possibleDuplicate ? NotificationPriority.HIGH : NotificationPriority.NORMAL,
          resourceType: 'patient_intake_submission',
          resourceId: submission.id,
          dedupeKey: `patient-intake-submitted:${submission.id}`,
        },
      });
      return { receivedAt: submission.createdAt };
    });
  }

  async list(user: AuthenticatedUser) {
    return this.prisma.$transaction(async (transaction) => {
      const submissions = await transaction.patientIntakeSubmission.findMany({
        where: { clinicId: user.clinicId },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          fullName: true,
          mobile: true,
          email: true,
          consentAt: true,
          createdAt: true,
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_INTAKE_SUBMISSIONS_VIEWED',
        resource: 'patient_intake_submission',
        metadata: { resultCount: submissions.length },
      });
      return submissions;
    });
  }

  async convertToDraft(user: AuthenticatedUser, id: string) {
    return this.prisma.$transaction(async (transaction) => {
      const submission = await transaction.patientIntakeSubmission.findFirst({
        where: { id, clinicId: user.clinicId },
        select: { id: true, fullName: true, mobile: true, email: true },
      });
      if (!submission) throw new NotFoundException('Pre-registration not found.');

      const payload: Prisma.InputJsonObject = {
        fullName: submission.fullName,
        mobile: submission.mobile,
        ...(submission.email ? { email: submission.email } : {}),
      };
      const draft = await transaction.patientDraft.create({
        data: { clinicId: user.clinicId, createdById: user.sub, payload },
        select: { id: true, payload: true, createdAt: true, updatedAt: true },
      });
      await transaction.patientIntakeSubmission.delete({ where: { id } });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_INTAKE_CONVERTED_TO_DRAFT',
        resource: 'patient_draft',
        resourceId: draft.id,
      });
      return draft;
    });
  }

  async discard(user: AuthenticatedUser, id: string) {
    return this.prisma.$transaction(async (transaction) => {
      const deleted = await transaction.patientIntakeSubmission.deleteMany({
        where: { id, clinicId: user.clinicId },
      });
      if (deleted.count === 0) throw new NotFoundException('Pre-registration not found.');
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_INTAKE_DISCARDED',
        resource: 'patient_intake_submission',
        resourceId: id,
      });
      return { id };
    });
  }
}
