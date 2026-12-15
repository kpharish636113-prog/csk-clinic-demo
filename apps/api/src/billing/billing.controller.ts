import {
  Body,
  Controller,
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
  CreateClinicServiceDto,
  CreateInvoiceDto,
  CreateInvoicePaymentDto,
  GenerateVisitInvoiceDto,
  ListClinicServicesQueryDto,
  ListInvoicesQueryDto,
  RefundInvoiceDto,
  UpdateClinicServiceDto,
  VoidInvoiceDto,
} from './billing.dto';
import { BillingService } from './billing.service';

const BILLING_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.RECEPTIONIST,
  UserRole.NURSE,
  UserRole.ACCOUNTANT,
  UserRole.PHARMACIST,
];

const SERVICE_MANAGERS = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
];

@Controller('billing')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...BILLING_ROLES)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('services')
  listServices(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListClinicServicesQueryDto,
  ) {
    return this.billing.listServices(user, query);
  }

  @Post('services')
  @Roles(...SERVICE_MANAGERS)
  createService(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateClinicServiceDto) {
    return this.billing.createService(user, body);
  }

  @Patch('services/:id')
  @Roles(...SERVICE_MANAGERS)
  updateService(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateClinicServiceDto,
  ) {
    return this.billing.updateService(user, id, body);
  }

  @Get('invoices')
  listInvoices(@CurrentUser() user: AuthenticatedUser, @Query() query: ListInvoicesQueryDto) {
    return this.billing.listInvoices(user, query);
  }

  @Post('invoices')
  createInvoice(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateInvoiceDto) {
    return this.billing.createInvoice(user, body);
  }

  @Post('visits/:encounterId/preview')
  @Roles(...BILLING_ROLES)
  previewVisitInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('encounterId', new ParseUUIDPipe()) encounterId: string,
  ) {
    return this.billing.previewVisitInvoice(user, encounterId);
  }

  @Post('visits/:encounterId/generate')
  @Roles(...BILLING_ROLES)
  generateVisitInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('encounterId', new ParseUUIDPipe()) encounterId: string,
    @Body() body: GenerateVisitInvoiceDto,
  ) {
    return this.billing.generateVisitInvoice(user, encounterId, body);
  }

  @Post('invoices/:id/refunds')
  @Roles(...SERVICE_MANAGERS)
  refundInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: RefundInvoiceDto,
  ) {
    return this.billing.refundInvoice(user, id, body);
  }

  @Get('invoices/:id')
  getInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.billing.getInvoice(user, id);
  }

  @Post('invoices/:id/payments')
  receivePayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: CreateInvoicePaymentDto,
  ) {
    return this.billing.receivePayment(user, id, body);
  }

  @Post('invoices/:id/void')
  @Roles(...SERVICE_MANAGERS)
  voidInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: VoidInvoiceDto,
  ) {
    return this.billing.voidInvoice(user, id, body);
  }
}
