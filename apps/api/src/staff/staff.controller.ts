import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  AcceptStaffInvitationDto,
  BulkStaffAttendanceDto,
  CreateStaffDto,
  CreateStaffLeaveDto,
  CreateStaffRoleDto,
  ReviewStaffLeaveDto,
  StaffAttendanceCorrectionDto,
  StaffDateQueryDto,
  StaffListQueryDto,
  StaffLoginAccessDto,
  StaffUserPermissionOverrideDto,
  UpdateStaffDto,
  UpdateStaffRoleDto,
} from './staff.dto';
import { StaffService } from './staff.service';

const MANAGERS: UserRole[] = [UserRole.SUPER_ADMIN, UserRole.CLINIC_OWNER, UserRole.CLINIC_ADMIN];
const STAFF_USERS = [
  ...MANAGERS,
  UserRole.RECEPTIONIST,
  UserRole.DOCTOR,
  UserRole.NURSE,
  UserRole.PHARMACIST,
  UserRole.LABORATORY_TECHNICIAN,
  UserRole.ACCOUNTANT,
  UserRole.CUSTOM,
];

@Controller('staff')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGERS)
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get('roles')
  listRoles(@CurrentUser() user: AuthenticatedUser) {
    return this.staff.listRoles(user.clinicId);
  }

  @Get('permissions/me')
  @Roles(...STAFF_USERS)
  getMyPermissions(@CurrentUser() user: AuthenticatedUser) {
    return this.staff.getMyPermissions(user);
  }

  @Post('roles')
  createRole(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateStaffRoleDto) {
    return this.staff.createRole(user, user.clinicId, body);
  }

  @Patch('roles/:id')
  updateRole(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateStaffRoleDto,
  ) {
    return this.staff.updateRole(user, user.clinicId, id, body);
  }

  @Get('members')
  listMembers(@CurrentUser() user: AuthenticatedUser, @Query() query: StaffListQueryDto) {
    return this.staff.listMembers(user.clinicId, query);
  }

  @Post('members')
  createMember(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateStaffDto) {
    return this.staff.createMember(user, body);
  }

  @Get('members/:id')
  @Roles(...STAFF_USERS)
  async getMember(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    if (!MANAGERS.includes(user.role)) {
      const own = await this.staff.getMyMember(user);
      if (own.id !== id) {
        throw new ForbiddenException('You can only view your own staff profile.');
      }
      return own;
    }
    return this.staff.getMember(user.clinicId, id);
  }

  @Get('me')
  @Roles(...STAFF_USERS)
  getMyMember(@CurrentUser() user: AuthenticatedUser) {
    return this.staff.getMyMember(user);
  }

  @Patch('members/:id')
  updateMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateStaffDto,
  ) {
    return this.staff.updateMember(user, user.clinicId, id, body);
  }

  @Delete('members/:id')
  archiveMember(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.staff.archiveMember(user, user.clinicId, id);
  }

  @Patch('members/:id/login-access')
  setLoginAccess(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: StaffLoginAccessDto,
  ) {
    return this.staff.setLoginAccess(user, user.clinicId, id, body.enabled);
  }

  @Post('members/:id/login-access/reset')
  resetLoginAccess(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.staff.resetLoginAccess(user, user.clinicId, id);
  }

  @Patch('members/:id/permissions')
  updateMemberPermissions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: StaffUserPermissionOverrideDto,
  ) {
    return this.staff.updateMemberPermissions(user, user.clinicId, id, body.permissions);
  }

  @Get('attendance')
  @Roles(...STAFF_USERS)
  listAttendance(@CurrentUser() user: AuthenticatedUser, @Query('date') date?: string) {
    return this.staff.listAttendance(user.clinicId, date, user);
  }

  @Patch('attendance')
  saveAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: BulkStaffAttendanceDto,
  ) {
    return this.staff.saveAttendance(user, body);
  }

  @Post('attendance/:staffId/check-in')
  @Roles(...STAFF_USERS)
  checkIn(@CurrentUser() user: AuthenticatedUser, @Param('staffId', new ParseUUIDPipe()) staffId: string) {
    return this.staff.checkIn(user, staffId);
  }

  @Post('attendance/:staffId/check-out')
  @Roles(...STAFF_USERS)
  checkOut(@CurrentUser() user: AuthenticatedUser, @Param('staffId', new ParseUUIDPipe()) staffId: string) {
    return this.staff.checkOut(user, staffId);
  }

  @Patch('attendance/:staffId/:date')
  correctAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('staffId', new ParseUUIDPipe()) staffId: string,
    @Param('date') date: string,
    @Body() body: StaffAttendanceCorrectionDto,
  ) {
    return this.staff.correctAttendance(user, user.clinicId, staffId, date, body);
  }

  @Get('leave')
  @Roles(...STAFF_USERS)
  listLeaveRequests(@CurrentUser() user: AuthenticatedUser, @Query() query: StaffDateQueryDto) {
    return this.staff.listLeaveRequests(user.clinicId, query, user);
  }

  @Post('leave')
  @Roles(...STAFF_USERS)
  createLeaveRequest(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateStaffLeaveDto) {
    return this.staff.createLeaveRequest(user, body);
  }

  @Patch('leave/:id/review')
  reviewLeaveRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ReviewStaffLeaveDto,
  ) {
    return this.staff.reviewLeaveRequest(user, user.clinicId, id, body);
  }

  @Patch('leave/:id/cancel')
  @Roles(...STAFF_USERS)
  cancelLeaveRequest(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.staff.cancelLeaveRequest(user, user.clinicId, id);
  }

  @Get('leave/:id/document')
  @Roles(...STAFF_USERS)
  getLeaveDocument(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.staff.getLeaveDocument(user, user.clinicId, id);
  }

  @Get('activity')
  listActivity(@CurrentUser() user: AuthenticatedUser, @Query() query: StaffDateQueryDto) {
    return this.staff.listActivity(user.clinicId, query);
  }
}

@Controller('staff/invitations')
export class StaffInvitationsController {
  constructor(private readonly staff: StaffService) {}

  @Post('complete')
  complete(@Body() body: AcceptStaffInvitationDto) {
    return this.staff.acceptInvitation(body);
  }
}
