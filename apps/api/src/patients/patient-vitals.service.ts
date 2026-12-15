import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import { assignedEncounterScope, assignedPatientScope } from './patient-access.utils';
import { CreatePatientVitalsDto } from './patient-vitals.dto';
import { normalizePatientVitals } from './patient-vitals.utils';

const VITALS_INCLUDE = {
  encounter: { select: { id: true, visitDate: true, doctorName: true } },
  recordedBy: { select: { id: true, email: true, role: true } },
} satisfies Prisma.PatientVitalsInclude;

@Injectable()
export class PatientVitalsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser, patientId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.findFirst({
        where: { id: patientId, clinicId: user.clinicId, ...assignedPatientScope(user) },
        select: { id: true },
      });
      if (!patient) throw new NotFoundException('Patient not found.');

      const records = await transaction.patientVitals.findMany({
        where: { clinicId: user.clinicId, patientId },
        include: VITALS_INCLUDE,
        orderBy: { recordedAt: 'desc' },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PATIENT_VITALS_VIEWED',
        resource: 'patient',
        resourceId: patientId,
        metadata: { resultCount: records.length },
      });
      return records;
    });
  }

  async create(
    user: AuthenticatedUser,
    patientId: string,
    encounterId: string,
    input: CreatePatientVitalsDto,
  ) {
    const data = normalizePatientVitals(input);

    try {
      return await this.prisma.$transaction(async (transaction) => {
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

        const record = await transaction.patientVitals.create({
          data: {
            clinicId: user.clinicId,
            patientId,
            encounterId,
            recordedById: user.sub,
            ...data,
          },
          include: VITALS_INCLUDE,
        });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'PATIENT_VITALS_RECORDED',
          resource: 'patient_vitals',
          resourceId: record.id,
          metadata: { patientId, encounterId },
        });
        return record;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('This vital record conflicts with an existing record.');
      }
      throw error;
    }
  }

}
