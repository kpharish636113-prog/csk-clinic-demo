import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CreatePharmacyOrderDto, UpdatePharmacyOrderStatusDto } from './pharmacy-order.dto';
import { PharmacyOrdersService } from './pharmacy-orders.service';

const PHARMACY_READERS = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.PHARMACIST,
  UserRole.ACCOUNTANT,
];

const PHARMACY_MANAGERS = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.PHARMACIST,
];

@Controller('pharmacy/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PHARMACY_READERS)
export class PharmacyOrdersController {
  constructor(private readonly orders: PharmacyOrdersService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.orders.list(user.clinicId);
  }

  @Post()
  @Roles(...PHARMACY_MANAGERS)
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreatePharmacyOrderDto) {
    return this.orders.create(user, body);
  }

  @Patch(':id/status')
  @Roles(...PHARMACY_MANAGERS)
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdatePharmacyOrderStatusDto,
  ) {
    return this.orders.updateStatus(user, id, body);
  }
}
