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
  CreateFinanceAccountDto,
  CreateFinanceEntryDto,
  CreateFinanceExpenseDto,
  FinanceLedgerQueryDto,
  FinanceMonthQueryDto,
  PayPayrollDto,
  SavePayrollDto,
  UpdateFinanceAccountDto,
} from './finance.dto';
import { FinanceService } from './finance.service';

const FINANCE_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.CLINIC_OWNER,
  UserRole.CLINIC_ADMIN,
  UserRole.ACCOUNTANT,
];

@Controller('finance')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...FINANCE_ROLES)
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('overview')
  overview(@CurrentUser() user: AuthenticatedUser, @Query() query: FinanceMonthQueryDto) {
    return this.finance.overview(user, query);
  }

  @Get('ledger')
  listLedger(@CurrentUser() user: AuthenticatedUser, @Query() query: FinanceLedgerQueryDto) {
    return this.finance.listLedger(user, query);
  }

  @Post('ledger')
  createEntry(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateFinanceEntryDto) {
    return this.finance.createEntry(user, body);
  }

  @Patch('ledger/:id/confirm')
  confirmEntry(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.finance.confirmEntry(user, id);
  }

  @Post('expenses')
  createExpense(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateFinanceExpenseDto) {
    return this.finance.createExpense(user, body);
  }

  @Get('accounts')
  listAccounts(@CurrentUser() user: AuthenticatedUser) {
    return this.finance.listAccounts(user);
  }

  @Post('accounts')
  createAccount(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateFinanceAccountDto) {
    return this.finance.createAccount(user, body);
  }

  @Patch('accounts/:id')
  updateAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateFinanceAccountDto,
  ) {
    return this.finance.updateAccount(user, id, body);
  }

  @Get('payroll')
  payroll(@CurrentUser() user: AuthenticatedUser, @Query() query: FinanceMonthQueryDto) {
    return this.finance.payroll(user, query);
  }

  @Post('payroll')
  savePayroll(@CurrentUser() user: AuthenticatedUser, @Body() body: SavePayrollDto) {
    return this.finance.savePayroll(user, body);
  }

  @Post('payroll/:id/pay')
  payPayroll(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: PayPayrollDto,
  ) {
    return this.finance.payPayroll(user, id, body);
  }
}
