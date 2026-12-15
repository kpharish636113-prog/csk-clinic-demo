import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  CreateConsultationPrescriptionDto,
  DispensePrescriptionMedicationDto,
} from './consultation-prescription.dto';
import { ConsultationPrescriptionsService } from './consultation-prescriptions.service';

const PRESCRIPTION_WRITERS = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.DOCTOR,
];

const DISPENSING_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.NURSE,
  UserRole.PHARMACIST,
];

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class ConsultationPrescriptionsController {
  constructor(private readonly prescriptions: ConsultationPrescriptionsService) {}

  @Post('patients/:patientId/consultations')
  @Roles(...PRESCRIPTION_WRITERS)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Body() body: CreateConsultationPrescriptionDto,
  ) {
    return this.prescriptions.create(user, patientId, body);
  }

  @Post('consultations/:consultationId/prescriptions')
  @Roles(...PRESCRIPTION_WRITERS)
  createRevision(
    @CurrentUser() user: AuthenticatedUser,
    @Param('consultationId', new ParseUUIDPipe()) consultationId: string,
    @Body() body: CreateConsultationPrescriptionDto,
  ) {
    return this.prescriptions.createRevision(user, consultationId, body);
  }

  @Post('prescription-medications/:medicationId/dispense')
  @Roles(...DISPENSING_ROLES)
  dispense(
    @CurrentUser() user: AuthenticatedUser,
    @Param('medicationId', new ParseUUIDPipe()) medicationId: string,
    @Body() body: DispensePrescriptionMedicationDto,
  ) {
    return this.prescriptions.dispense(user, medicationId, body);
  }
}
