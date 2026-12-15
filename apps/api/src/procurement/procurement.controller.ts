import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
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
  CreatePurchaseOrderDto,
  CreateSupplierDto,
  ReceivePurchaseOrderDto,
  UpdateSupplierDto,
} from './procurement.dto';
import { ProcurementService } from './procurement.service';

const PROCUREMENT_READERS = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.PHARMACIST,
  UserRole.ACCOUNTANT,
];

const PROCUREMENT_MANAGERS = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.PHARMACIST,
];

@Controller('procurement')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PROCUREMENT_READERS)
export class ProcurementController {
  constructor(private readonly procurement: ProcurementService) {}

  @Get('suppliers')
  listSuppliers(@CurrentUser() user: AuthenticatedUser) {
    return this.procurement.listSuppliers(user.clinicId);
  }

  @Post('suppliers')
  @Roles(...PROCUREMENT_MANAGERS)
  createSupplier(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateSupplierDto) {
    return this.procurement.createSupplier(user, body);
  }

  @Patch('suppliers/:id')
  @Roles(...PROCUREMENT_MANAGERS)
  updateSupplier(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateSupplierDto,
  ) {
    return this.procurement.updateSupplier(user, id, body);
  }

  @Get('purchase-orders')
  listOrders(@CurrentUser() user: AuthenticatedUser) {
    return this.procurement.listOrders(user.clinicId);
  }

  @Post('purchase-orders')
  @Roles(...PROCUREMENT_MANAGERS)
  createOrder(@CurrentUser() user: AuthenticatedUser, @Body() body: CreatePurchaseOrderDto) {
    return this.procurement.createOrder(user, body);
  }

  @Post('purchase-orders/:id/receive')
  @Roles(...PROCUREMENT_MANAGERS)
  receiveOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ReceivePurchaseOrderDto,
  ) {
    return this.procurement.receiveOrder(user, id, body);
  }

  @Post('purchase-orders/:id/cancel')
  @Roles(...PROCUREMENT_MANAGERS)
  cancelOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.procurement.cancelOrder(user, id);
  }
}
