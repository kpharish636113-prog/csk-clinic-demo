import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser } from '../auth/auth.types';
import { UserRole } from '@prisma/client';
import { LaboratoryService } from './laboratory.service';
import { CreateLabOrderDto, UpdateLabOrderDto } from './laboratory.dto';

const LAB_USERS = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.DOCTOR,
  UserRole.NURSE,
  UserRole.LABORATORY_TECHNICIAN,
] as UserRole[];

@Controller('laboratory')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...LAB_USERS)
export class LaboratoryController {
  constructor(private readonly laboratory: LaboratoryService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('encounterId') encounterId?: string,
  ) {
    return this.laboratory.list(user, encounterId);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateLabOrderDto,
  ) {
    return this.laboratory.create(user, input);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() input: UpdateLabOrderDto,
  ) {
    return this.laboratory.update(user, id, input);
  }
}
