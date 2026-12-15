import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SaveNurseIntakeDto } from './nurse-intake.dto';
import { RecordMedicationAdministrationDto } from './nursing.dto';
import { NursingService } from './nursing.service';

const NURSING_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.NURSE,
  UserRole.DOCTOR,
];

@Controller('nursing')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...NURSING_ROLES)
export class NursingController {
  constructor(private readonly nursing: NursingService) {}

  @Get('queue/:queueTokenId/intake')
  getQueueIntake(
    @CurrentUser() user: AuthenticatedUser,
    @Param('queueTokenId', new ParseUUIDPipe()) queueTokenId: string,
  ) {
    return this.nursing.getQueueIntake(user, queueTokenId);
  }

  @Patch('queue/:queueTokenId/intake')
  @Roles(UserRole.SUPER_ADMIN, UserRole.CLINIC_OWNER, UserRole.CLINIC_ADMIN, UserRole.NURSE)
  saveQueueIntake(
    @CurrentUser() user: AuthenticatedUser,
    @Param('queueTokenId', new ParseUUIDPipe()) queueTokenId: string,
    @Body() body: SaveNurseIntakeDto,
  ) {
    return this.nursing.saveQueueIntake(user, queueTokenId, body);
  }

  @Post('queue/:queueTokenId/intake/acknowledge')
  @Roles(UserRole.DOCTOR)
  acknowledgeQueueIntake(
    @CurrentUser() user: AuthenticatedUser,
    @Param('queueTokenId', new ParseUUIDPipe()) queueTokenId: string,
  ) {
    return this.nursing.acknowledgeQueueIntake(user, queueTokenId);
  }

  @Post('encounters/:encounterId/sync')
  sync(
    @CurrentUser() user: AuthenticatedUser,
    @Param('encounterId', new ParseUUIDPipe()) encounterId: string,
  ) {
    return this.nursing.syncEncounterOrders(user, encounterId);
  }

  @Get('encounters/:encounterId')
  getOrders(
    @CurrentUser() user: AuthenticatedUser,
    @Param('encounterId', new ParseUUIDPipe()) encounterId: string,
  ) {
    return this.nursing.getEncounterOrders(user, encounterId);
  }

  @Post('orders/:orderId/administrations')
  @Roles(
    UserRole.SUPER_ADMIN,
    UserRole.CLINIC_OWNER,
    UserRole.CLINIC_ADMIN,
    UserRole.NURSE,
  )
  recordAdministration(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body() body: RecordMedicationAdministrationDto,
  ) {
    return this.nursing.recordAdministration(user, orderId, body);
  }
}
