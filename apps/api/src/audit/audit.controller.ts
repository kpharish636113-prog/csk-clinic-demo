import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AddInvestigationNoteDto, AuditQueryDto } from './audit.dto';
import { AuditService } from './audit.service';

const ADMINS = [UserRole.SUPER_ADMIN, UserRole.CLINIC_OWNER, UserRole.CLINIC_ADMIN];

@Controller('audit')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...ADMINS)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: AuditQueryDto) {
    return this.audit.list(user.clinicId, query);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.audit.detail(user.clinicId, id);
  }

  @Post(':id/notes')
  addNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: AddInvestigationNoteDto,
  ) {
    return this.audit.addInvestigationNote(user, user.clinicId, id, body.note);
  }
}
