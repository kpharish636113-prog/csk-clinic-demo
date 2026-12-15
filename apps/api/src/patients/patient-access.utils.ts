import { Prisma, UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';

export function assignedPatientScope(user: AuthenticatedUser): Prisma.PatientWhereInput {
  return user.role === UserRole.DOCTOR
    ? { queueTokens: { some: { clinicId: user.clinicId, doctorId: user.sub } } }
    : {};
}

export function assignedEncounterScope(user: AuthenticatedUser): Prisma.PatientEncounterWhereInput {
  return user.role === UserRole.DOCTOR
    ? { queueToken: { is: { doctorId: user.sub } } }
    : {};
}
