import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  CreateFamilyHistoryMemberDto,
  CreateMedicalConditionsDto,
  UpdateFamilyHistoryMemberDto,
  UpdateFemaleHistoryDto,
  UpdateMedicalConditionDto,
  UpdatePersonalHistoryDto,
} from './patient-history.dto';
import { PatientHistoryService } from './patient-history.service';

const HISTORY_READERS = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.DOCTOR,
  UserRole.NURSE,
];

const HISTORY_WRITERS = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.DOCTOR,
];

@Controller('patients/:patientId/history')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PatientHistoryController {
  constructor(private readonly history: PatientHistoryService) {}

  @Get()
  @Roles(...HISTORY_READERS)
  getHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
  ) {
    return this.history.getHistory(user, patientId);
  }

  @Post('conditions')
  @Roles(...HISTORY_WRITERS)
  createMedicalConditions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Body() body: CreateMedicalConditionsDto,
  ) {
    return this.history.createMedicalConditions(user, patientId, body);
  }

  @Patch('conditions/:conditionId')
  @Roles(...HISTORY_WRITERS)
  updateMedicalCondition(
    @CurrentUser() user: AuthenticatedUser,
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Param('conditionId', new ParseUUIDPipe()) conditionId: string,
    @Body() body: UpdateMedicalConditionDto,
  ) {
    return this.history.updateMedicalCondition(user, patientId, conditionId, body);
  }

  @Post('family-members')
  @Roles(...HISTORY_WRITERS)
  createFamilyMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Body() body: CreateFamilyHistoryMemberDto,
  ) {
    return this.history.createFamilyMember(user, patientId, body);
  }

  @Patch('family-members/:memberId')
  @Roles(...HISTORY_WRITERS)
  updateFamilyMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Param('memberId', new ParseUUIDPipe()) memberId: string,
    @Body() body: UpdateFamilyHistoryMemberDto,
  ) {
    return this.history.updateFamilyMember(user, patientId, memberId, body);
  }

  @Put('personal')
  @Roles(...HISTORY_WRITERS)
  updatePersonalHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Body() body: UpdatePersonalHistoryDto,
  ) {
    return this.history.updatePersonalHistory(user, patientId, body);
  }

  @Put('female')
  @Roles(...HISTORY_WRITERS)
  updateFemaleHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Body() body: UpdateFemaleHistoryDto,
  ) {
    return this.history.updateFemaleHistory(user, patientId, body);
  }
}
