import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FinanceEntryCategory,
  FinanceEntryStatus,
  FinanceEntryType,
  Prisma,
  StaffAttendanceStatus,
  StaffLeaveStatus,
  StaffLeaveType,
  StaffPayrollStatus,
  StaffStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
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
import {
  calculatePayroll,
  dateInTimezone,
  ensureClinicReceiptsAccount,
  financePeriod,
  isoDate,
  roundMoney,
} from './finance.utils';

const INCOME_CATEGORIES: FinanceEntryCategory[] = [
  FinanceEntryCategory.CONSULTATION,
  FinanceEntryCategory.PHARMACY_SALE,
  FinanceEntryCategory.OTHER_INCOME,
];
const EXPENSE_CATEGORIES: FinanceEntryCategory[] = [
  FinanceEntryCategory.OFFICE_EXPENSE,
  FinanceEntryCategory.RENT,
  FinanceEntryCategory.UTILITIES,
  FinanceEntryCategory.SUPPLIES,
  FinanceEntryCategory.EQUIPMENT,
  FinanceEntryCategory.OTHER_EXPENSE,
];

type FinanceTransaction = Prisma.TransactionClient;
type AttendanceTotals = {
  presentDays: number;
  lateDays: number;
  halfDays: number;
  absentDays: number;
  approvedLeaveDays: number;
  unpaidLeaveDays: number;
};

function sumAmounts<T extends { amount: Prisma.Decimal }>(items: T[]): Prisma.Decimal {
  return items.reduce((sum, item) => sum.plus(item.amount), new Prisma.Decimal(0));
}

function dateSpanDays(start: Date, end: Date): number {
  return Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
}

function overlapDays(start: Date, end: Date, periodStart: Date, periodEnd: Date): number {
  const first = Math.max(start.getTime(), periodStart.getTime());
  const last = Math.min(end.getTime(), periodEnd.getTime());
  return last < first ? 0 : dateSpanDays(new Date(first), new Date(last));
}

@Injectable()
export class FinanceService {
  constructor(private readonly prisma: PrismaService) {}

  async listAccounts(user: AuthenticatedUser) {
    return this.prisma.$transaction(async (transaction) => {
      await ensureClinicReceiptsAccount(transaction, user.clinicId);
      return this.accountsWithBalances(transaction, user.clinicId);
    });
  }

  async createAccount(user: AuthenticatedUser, input: CreateFinanceAccountDto) {
    const name = input.name.trim();
    if (!name) throw new BadRequestException('Account name is required.');
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const account = await transaction.financeAccount.create({
          data: {
            clinicId: user.clinicId,
            name,
            accountType: input.accountType,
            openingBalance: new Prisma.Decimal(String(input.openingBalance ?? 0)),
          },
        });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'FINANCE_ACCOUNT_CREATED',
          resource: 'finance-account',
          resourceId: account.id,
          metadata: { name, accountType: account.accountType },
        });
        return { ...account, balance: account.openingBalance.toFixed(2) };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An account with this name already exists.');
      }
      throw error;
    }
  }

  async updateAccount(user: AuthenticatedUser, id: string, input: UpdateFinanceAccountDto) {
    if (!Object.keys(input).length) throw new BadRequestException('Provide account details to update.');
    const existing = await this.prisma.financeAccount.findFirst({
      where: { id, clinicId: user.clinicId },
    });
    if (!existing) throw new NotFoundException('Finance account not found.');
    if (existing.name === 'Clinic receipts' && input.active === false) {
      throw new ConflictException('The clinic receipts account cannot be deactivated.');
    }
    if (input.name !== undefined && !input.name.trim()) {
      throw new BadRequestException('Account name cannot be empty.');
    }
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const account = await transaction.financeAccount.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.accountType !== undefined ? { accountType: input.accountType } : {}),
            ...(input.active !== undefined ? { active: input.active } : {}),
          },
        });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'FINANCE_ACCOUNT_UPDATED',
          resource: 'finance-account',
          resourceId: id,
          metadata: { fields: Object.keys(input) },
        });
        return account;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An account with this name already exists.');
      }
      throw error;
    }
  }

  async overview(user: AuthenticatedUser, query: FinanceMonthQueryDto) {
    const period = financePeriod(query.month);
    const chartStart = new Date(Date.UTC(
      period.start.getUTCFullYear(),
      period.start.getUTCMonth() - 5,
      1,
    ));
    return this.prisma.$transaction(async (transaction) => {
      await ensureClinicReceiptsAccount(transaction, user.clinicId);
      const [monthEntries, chartEntries, accounts, doctorPayments] = await Promise.all([
        transaction.financeLedgerEntry.findMany({
          where: {
            clinicId: user.clinicId,
            status: FinanceEntryStatus.CONFIRMED,
            entryDate: { gte: period.start, lt: period.nextMonth },
          },
          select: { entryType: true, category: true, amount: true },
        }),
        transaction.financeLedgerEntry.findMany({
          where: {
            clinicId: user.clinicId,
            status: FinanceEntryStatus.CONFIRMED,
            entryDate: { gte: chartStart, lt: period.nextMonth },
          },
          select: { entryType: true, entryDate: true, amount: true },
        }),
        this.accountsWithBalances(transaction, user.clinicId),
        transaction.invoicePayment.findMany({
          where: {
            clinicId: user.clinicId,
            paidAt: { gte: period.start, lt: period.nextMonth },
            invoice: {
              voidedAt: null,
              encounterId: { not: null },
            },
          },
          select: {
            amount: true,
            invoice: {
              select: {
                encounter: { select: { doctorName: true } },
              },
            },
          },
        }),
      ]);
      const income = sumAmounts(monthEntries.filter((entry) => entry.entryType === FinanceEntryType.INCOME));
      const expenses = sumAmounts(monthEntries.filter((entry) => entry.entryType === FinanceEntryType.EXPENSE));
      const incomeByHead = this.amountsByCategory(
        monthEntries.filter((entry) => entry.entryType === FinanceEntryType.INCOME),
      );
      const expenseByHead = this.amountsByCategory(
        monthEntries.filter((entry) => entry.entryType === FinanceEntryType.EXPENSE),
      );
      const chart = new Map<string, { income: number; expense: number }>();
      for (let monthOffset = 0; monthOffset < 6; monthOffset += 1) {
        const date = new Date(Date.UTC(
          chartStart.getUTCFullYear(),
          chartStart.getUTCMonth() + monthOffset,
          1,
        ));
        chart.set(date.toISOString().slice(0, 7), { income: 0, expense: 0 });
      }
      for (const entry of chartEntries) {
        const month = entry.entryDate.toISOString().slice(0, 7);
        const point = chart.get(month);
        if (point) point[entry.entryType === FinanceEntryType.INCOME ? 'income' : 'expense'] += entry.amount.toNumber();
      }
      const doctorRevenue = new Map<string, number>();
      for (const payment of doctorPayments) {
        const doctor = payment.invoice.encounter?.doctorName?.trim() || 'Unassigned doctor';
        doctorRevenue.set(doctor, (doctorRevenue.get(doctor) || 0) + payment.amount.toNumber());
      }
      return {
        month: period.month,
        netProfit: income.minus(expenses).toFixed(2),
        income: income.toFixed(2),
        expenses: expenses.toFixed(2),
        accountBalance: accounts.reduce((total, account) => total + Number(account.balance), 0).toFixed(2),
        accounts,
        incomeByHead,
        expenseByHead,
        incomeVsExpense: [...chart.entries()].map(([month, values]) => ({
          month,
          income: roundMoney(values.income),
          expenses: roundMoney(values.expense),
        })),
        doctorRevenue: [...doctorRevenue.entries()]
          .map(([doctor, amount]) => ({ doctor, amount: roundMoney(amount) }))
          .sort((a, b) => b.amount - a.amount),
      };
    });
  }

  async listLedger(user: AuthenticatedUser, query: FinanceLedgerQueryDto) {
    const period = financePeriod(query.month);
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Page must be positive and limit must be between 1 and 100.');
    }
    const where: Prisma.FinanceLedgerEntryWhereInput = {
      clinicId: user.clinicId,
      entryDate: { gte: period.start, lt: period.nextMonth },
      status: query.status ?? { not: FinanceEntryStatus.VOIDED },
      ...(query.entryType ? { entryType: query.entryType } : {}),
      ...(query.officeExpenses
        ? { category: { in: EXPENSE_CATEGORIES } }
        : query.category ? { category: query.category } : {}),
      ...(query.accountId ? { accountId: query.accountId } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.financeLedgerEntry.findMany({
        where,
        include: {
          account: { select: { id: true, name: true, accountType: true } },
          recordedBy: { select: { email: true } },
        },
        orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.financeLedgerEntry.count({ where }),
    ]);
    return {
      items: items.map((item) => ({
        ...item,
        amount: item.amount.toFixed(2),
        entryDate: item.entryDate.toISOString().slice(0, 10),
      })),
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    };
  }

  async createEntry(user: AuthenticatedUser, input: CreateFinanceEntryDto) {
    const incomeCategory = INCOME_CATEGORIES.includes(input.category);
    const expenseCategory = EXPENSE_CATEGORIES.includes(input.category);
    if (
      (input.entryType === FinanceEntryType.INCOME && !incomeCategory)
      || (input.entryType === FinanceEntryType.EXPENSE && !expenseCategory)
    ) {
      throw new BadRequestException('Choose a category that matches the transaction type.');
    }
    return this.writePendingEntry(user, input);
  }

  async createExpense(user: AuthenticatedUser, input: CreateFinanceExpenseDto) {
    return this.writePendingEntry(user, { ...input, entryType: FinanceEntryType.EXPENSE });
  }

  private async writePendingEntry(
    user: AuthenticatedUser,
    input: CreateFinanceEntryDto | (CreateFinanceExpenseDto & { entryType: FinanceEntryType }),
  ) {
    const entryDate = isoDate(input.entryDate, 'Transaction date');
    const amount = new Prisma.Decimal(String(input.amount)).toDecimalPlaces(2);
    if (amount.lessThanOrEqualTo(0)) throw new BadRequestException('Amount must be greater than zero.');
    return this.prisma.$transaction(async (transaction) => {
      const account = await transaction.financeAccount.findFirst({
        where: { id: input.accountId, clinicId: user.clinicId, active: true },
        select: { id: true },
      });
      if (!account) throw new NotFoundException('Select an active account belonging to this clinic.');
      const entry = await transaction.financeLedgerEntry.create({
        data: {
          clinicId: user.clinicId,
          accountId: account.id,
          entryType: input.entryType,
          category: input.category,
          status: FinanceEntryStatus.PENDING,
          amount,
          entryDate,
          description: input.description.trim(),
          reference: input.reference?.trim() || null,
          recordedById: user.sub,
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'FINANCE_ENTRY_RECORDED',
        resource: 'finance-ledger-entry',
        resourceId: entry.id,
        metadata: { entryType: entry.entryType, category: entry.category, amount: amount.toFixed(2) },
      });
      return entry;
    });
  }

  async confirmEntry(user: AuthenticatedUser, id: string) {
    return this.prisma.$transaction(async (transaction) => {
      const entry = await transaction.financeLedgerEntry.findFirst({
        where: { id, clinicId: user.clinicId },
      });
      if (!entry) throw new NotFoundException('Ledger entry not found.');
      if (entry.status === FinanceEntryStatus.CONFIRMED) return entry;
      if (entry.status !== FinanceEntryStatus.PENDING) {
        throw new ConflictException('Only pending ledger entries can be confirmed.');
      }
      const updated = await transaction.financeLedgerEntry.updateMany({
        where: { id, clinicId: user.clinicId, status: FinanceEntryStatus.PENDING },
        data: { status: FinanceEntryStatus.CONFIRMED },
      });
      if (updated.count !== 1) throw new ConflictException('Ledger entry changed concurrently. Refresh and retry.');
      const confirmed = await transaction.financeLedgerEntry.findFirstOrThrow({ where: { id, clinicId: user.clinicId } });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'FINANCE_ENTRY_CONFIRMED',
        resource: 'finance-ledger-entry',
        resourceId: id,
        metadata: { amount: entry.amount.toFixed(2), entryType: entry.entryType },
      });
      return confirmed;
    });
  }

  async payroll(user: AuthenticatedUser, query: FinanceMonthQueryDto) {
    const period = financePeriod(query.month);
    return this.prisma.$transaction(async (transaction) => {
      const [staff, leaves, attendance] = await Promise.all([
        transaction.staffProfile.findMany({
          where: { clinicId: user.clinicId, status: StaffStatus.ACTIVE },
          include: {
            role: { select: { name: true } },
            payrollRecords: { where: { periodStart: period.start }, take: 1 },
          },
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        }),
        transaction.staffLeaveRequest.findMany({
          where: {
            clinicId: user.clinicId,
            status: StaffLeaveStatus.APPROVED,
            leaveType: StaffLeaveType.UNPAID,
            startDate: { lt: period.nextMonth },
            endDate: { gte: period.start },
          },
          select: { staffId: true, startDate: true, endDate: true },
        }),
        transaction.staffAttendance.findMany({
          where: {
            clinicId: user.clinicId,
            attendanceDate: { gte: period.start, lt: period.nextMonth },
            staff: { status: StaffStatus.ACTIVE },
          },
          select: { staffId: true, status: true },
        }),
      ]);
      const items = staff.map((member) => {
        const saved = member.payrollRecords[0];
        const totals = this.attendanceTotals(member.id, leaves, attendance, period);
        const basePay = saved?.basePay.toNumber() ?? 0;
        const allowances = saved?.allowances.toNumber() ?? 0;
        const deductions = saved?.deductions.toNumber() ?? 0;
        const computed = calculatePayroll(basePay, allowances, deductions, totals.unpaidLeaveDays, period.daysInMonth);
        const isPaid = saved?.status === StaffPayrollStatus.PAID;
        return {
          id: saved?.id ?? null,
          staffId: member.id,
          employeeId: member.employeeId,
          name: `${member.firstName} ${member.lastName}`.trim(),
          role: member.role.name,
          department: member.department,
          basePay: isPaid ? saved.basePay.toFixed(2) : basePay.toFixed(2),
          allowances: isPaid ? saved.allowances.toFixed(2) : allowances.toFixed(2),
          deductions: isPaid ? saved.deductions.toFixed(2) : deductions.toFixed(2),
          unpaidLeaveDays: isPaid ? saved.unpaidLeaveDays.toNumber() : totals.unpaidLeaveDays,
          leaveDeduction: isPaid ? saved.leaveDeduction.toFixed(2) : computed.leaveDeduction.toFixed(2),
          netPay: isPaid ? saved.netPay.toFixed(2) : computed.netPay.toFixed(2),
          status: saved?.status ?? 'DRAFT',
          paidAt: saved?.paidAt ?? null,
          attendance: totals,
        };
      });
      const totalPayroll = items.reduce((total, item) => total + Number(item.netPay), 0);
      const paid = items.filter((item) => item.status === StaffPayrollStatus.PAID)
        .reduce((total, item) => total + Number(item.netPay), 0);
      return {
        month: period.month,
        summary: {
          totalPayroll: roundMoney(totalPayroll).toFixed(2),
          paid: roundMoney(paid).toFixed(2),
          outstanding: roundMoney(totalPayroll - paid).toFixed(2),
        },
        items,
      };
    });
  }

  async savePayroll(user: AuthenticatedUser, input: SavePayrollDto) {
    const period = financePeriod(input.month);
    const saved = await this.prisma.$transaction(async (transaction) => {
      const staff = await transaction.staffProfile.findFirst({
        where: { id: input.staffId, clinicId: user.clinicId, status: StaffStatus.ACTIVE },
        select: { id: true },
      });
      if (!staff) throw new NotFoundException('Active staff member not found.');
      const existing = await transaction.staffPayroll.findUnique({
        where: { clinicId_staffId_periodStart: { clinicId: user.clinicId, staffId: staff.id, periodStart: period.start } },
      });
      if (existing?.status === StaffPayrollStatus.PAID) {
        throw new ConflictException('Paid payroll cannot be edited.');
      }
      const totals = await this.staffAttendanceTotals(transaction, user.clinicId, staff.id, period);
      const basePay = new Prisma.Decimal(String(input.basePay)).toDecimalPlaces(2);
      const allowances = new Prisma.Decimal(String(input.allowances)).toDecimalPlaces(2);
      const deductions = new Prisma.Decimal(String(input.deductions)).toDecimalPlaces(2);
      const computed = calculatePayroll(
        basePay.toNumber(),
        allowances.toNumber(),
        deductions.toNumber(),
        totals.unpaidLeaveDays,
        period.daysInMonth,
      );
      const payroll = await transaction.staffPayroll.upsert({
        where: {
          clinicId_staffId_periodStart: {
            clinicId: user.clinicId,
            staffId: staff.id,
            periodStart: period.start,
          },
        },
        create: {
          clinicId: user.clinicId,
          staffId: staff.id,
          periodStart: period.start,
          basePay,
          allowances,
          deductions,
          unpaidLeaveDays: new Prisma.Decimal(String(totals.unpaidLeaveDays)),
          leaveDeduction: new Prisma.Decimal(String(computed.leaveDeduction)),
          netPay: new Prisma.Decimal(String(computed.netPay)),
          createdById: user.sub,
        },
        update: {
          basePay,
          allowances,
          deductions,
          unpaidLeaveDays: new Prisma.Decimal(String(totals.unpaidLeaveDays)),
          leaveDeduction: new Prisma.Decimal(String(computed.leaveDeduction)),
          netPay: new Prisma.Decimal(String(computed.netPay)),
          status: StaffPayrollStatus.UNPAID,
          paidAt: null,
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'STAFF_PAYROLL_SAVED',
        resource: 'staff-payroll',
        resourceId: payroll.id,
        metadata: { staffId: staff.id, month: period.month, netPay: payroll.netPay.toFixed(2) },
      });
      return payroll;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return {
      id: saved.id,
      staffId: saved.staffId,
      month: period.month,
      basePay: saved.basePay.toFixed(2),
      allowances: saved.allowances.toFixed(2),
      deductions: saved.deductions.toFixed(2),
      unpaidLeaveDays: saved.unpaidLeaveDays.toNumber(),
      leaveDeduction: saved.leaveDeduction.toFixed(2),
      netPay: saved.netPay.toFixed(2),
      status: saved.status,
    };
  }

  async payPayroll(user: AuthenticatedUser, id: string, input: PayPayrollDto) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const payroll = await transaction.staffPayroll.findFirst({
          where: { id, clinicId: user.clinicId },
          include: { staff: { select: { firstName: true, lastName: true } } },
        });
        if (!payroll) throw new NotFoundException('Payroll record not found.');
        if (payroll.status === StaffPayrollStatus.PAID) {
          const entry = await transaction.financeLedgerEntry.findFirst({
            where: { clinicId: user.clinicId, payrollId: payroll.id },
          });
          if (!entry) throw new ConflictException('Paid payroll is missing its linked expense transaction.');
          return { ...payroll, ledgerEntry: entry, alreadyPaid: true };
        }
        const account = await transaction.financeAccount.findFirst({
          where: { id: input.accountId, clinicId: user.clinicId, active: true },
          select: { id: true },
        });
        if (!account) throw new NotFoundException('Select an active account belonging to this clinic.');
        const month = payroll.periodStart.toISOString().slice(0, 7);
        const period = financePeriod(month);
        const totals = await this.staffAttendanceTotals(transaction, user.clinicId, payroll.staffId, period);
        const computed = calculatePayroll(
          payroll.basePay.toNumber(),
          payroll.allowances.toNumber(),
          payroll.deductions.toNumber(),
          totals.unpaidLeaveDays,
          period.daysInMonth,
        );
        if (computed.netPay <= 0) throw new BadRequestException('A zero-value payroll cannot be paid.');
        const clinic = await transaction.clinic.findUnique({
          where: { id: user.clinicId },
          select: { timezone: true },
        });
        if (!clinic) throw new NotFoundException('Clinic not found.');
        const paidAt = new Date();
        const entryDate = dateInTimezone(paidAt, clinic.timezone);
        const updatedPayroll = await transaction.staffPayroll.update({
          where: { id: payroll.id },
          data: {
            unpaidLeaveDays: new Prisma.Decimal(String(totals.unpaidLeaveDays)),
            leaveDeduction: new Prisma.Decimal(String(computed.leaveDeduction)),
            netPay: new Prisma.Decimal(String(computed.netPay)),
            status: StaffPayrollStatus.PAID,
            paidAt,
          },
        });
        const ledgerEntry = await transaction.financeLedgerEntry.create({
          data: {
            clinicId: user.clinicId,
            accountId: account.id,
            entryType: FinanceEntryType.EXPENSE,
            category: FinanceEntryCategory.STAFF_SALARY,
            status: FinanceEntryStatus.CONFIRMED,
            amount: new Prisma.Decimal(String(computed.netPay)),
            entryDate,
            description: `Salary payment - ${payroll.staff.firstName} ${payroll.staff.lastName} - ${month}`.slice(0, 240),
            reference: `PAYROLL-${month}-${payroll.staffId}`,
            payrollId: payroll.id,
            recordedById: user.sub,
          },
        });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'STAFF_PAYROLL_PAID',
          resource: 'staff-payroll',
          resourceId: payroll.id,
          metadata: { month, amount: computed.netPay.toFixed(2), ledgerEntryId: ledgerEntry.id },
        });
        return { ...updatedPayroll, ledgerEntry, alreadyPaid: false };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError
        && (error.code === 'P2002' || error.code === 'P2034')
      ) {
        const existing = await this.prisma.staffPayroll.findFirst({
          where: { id, clinicId: user.clinicId, status: StaffPayrollStatus.PAID },
          include: { ledgerEntry: true },
        });
        if (existing?.ledgerEntry) return { ...existing, alreadyPaid: true };
        throw new ConflictException('Payroll changed concurrently. Refresh and retry.');
      }
      throw error;
    }
  }

  private async staffAttendanceTotals(
    transaction: FinanceTransaction,
    clinicId: string,
    staffId: string,
    period: ReturnType<typeof financePeriod>,
  ): Promise<AttendanceTotals> {
    const [leaves, attendance] = await Promise.all([
      transaction.staffLeaveRequest.findMany({
        where: {
          clinicId,
          staffId,
          status: StaffLeaveStatus.APPROVED,
          leaveType: StaffLeaveType.UNPAID,
          startDate: { lt: period.nextMonth },
          endDate: { gte: period.start },
        },
        select: { startDate: true, endDate: true },
      }),
      transaction.staffAttendance.findMany({
        where: {
          clinicId,
          staffId,
          attendanceDate: { gte: period.start, lt: period.nextMonth },
        },
        select: { status: true },
      }),
    ]);
    const approvedUnpaidLeaveDays = leaves.reduce((sum, leave) =>
      sum + overlapDays(leave.startDate, leave.endDate, period.start, new Date(period.nextMonth.getTime() - 86400000)), 0);
    const presentDays = attendance.filter((record) => record.status === StaffAttendanceStatus.PRESENT).length;
    const lateDays = attendance.filter((record) => record.status === StaffAttendanceStatus.LATE).length;
    const halfDays = attendance.filter((record) => record.status === StaffAttendanceStatus.HALF_DAY).length;
    const absentDays = attendance.filter((record) => record.status === StaffAttendanceStatus.ABSENT).length;
    const approvedLeaveDays = attendance.filter((record) => record.status === StaffAttendanceStatus.ON_LEAVE).length;
    return {
      presentDays,
      lateDays,
      halfDays,
      absentDays,
      approvedLeaveDays,
      unpaidLeaveDays: roundMoney(approvedUnpaidLeaveDays + absentDays + halfDays / 2),
    };
  }

  private attendanceTotals(
    staffId: string,
    leaves: { staffId: string; startDate: Date; endDate: Date }[],
    attendance: { staffId: string; status: StaffAttendanceStatus }[],
    period: ReturnType<typeof financePeriod>,
  ): AttendanceTotals {
    const staffLeaves = leaves.filter((leave) => leave.staffId === staffId);
    const staffAttendance = attendance.filter((record) => record.staffId === staffId);
    const approvedUnpaidLeaveDays = staffLeaves.reduce((sum, leave) =>
      sum + overlapDays(leave.startDate, leave.endDate, period.start, new Date(period.nextMonth.getTime() - 86400000)), 0);
    const presentDays = staffAttendance.filter((record) => record.status === StaffAttendanceStatus.PRESENT).length;
    const lateDays = staffAttendance.filter((record) => record.status === StaffAttendanceStatus.LATE).length;
    const halfDays = staffAttendance.filter((record) => record.status === StaffAttendanceStatus.HALF_DAY).length;
    const absentDays = staffAttendance.filter((record) => record.status === StaffAttendanceStatus.ABSENT).length;
    const approvedLeaveDays = staffAttendance.filter((record) => record.status === StaffAttendanceStatus.ON_LEAVE).length;
    return {
      presentDays,
      lateDays,
      halfDays,
      absentDays,
      approvedLeaveDays,
      unpaidLeaveDays: roundMoney(approvedUnpaidLeaveDays + absentDays + halfDays / 2),
    };
  }

  private async accountsWithBalances(transaction: FinanceTransaction, clinicId: string) {
    const [accounts, totals] = await Promise.all([
      transaction.financeAccount.findMany({
        where: { clinicId },
        orderBy: [{ active: 'desc' }, { name: 'asc' }],
      }),
      transaction.financeLedgerEntry.groupBy({
        by: ['accountId', 'entryType'],
        where: { clinicId, status: FinanceEntryStatus.CONFIRMED },
        _sum: { amount: true },
      }),
    ]);
    return accounts.map((account) => {
      const accountTotals = totals.filter((total) => total.accountId === account.id);
      const income = accountTotals.find((total) => total.entryType === FinanceEntryType.INCOME)?._sum.amount ?? new Prisma.Decimal(0);
      const expenses = accountTotals.find((total) => total.entryType === FinanceEntryType.EXPENSE)?._sum.amount ?? new Prisma.Decimal(0);
      return {
        ...account,
        openingBalance: account.openingBalance.toFixed(2),
        balance: account.openingBalance.plus(income).minus(expenses).toFixed(2),
      };
    });
  }

  private amountsByCategory(
    entries: { category: FinanceEntryCategory; amount: Prisma.Decimal }[],
  ) {
    const totals = new Map<FinanceEntryCategory, Prisma.Decimal>();
    for (const entry of entries) {
      totals.set(entry.category, (totals.get(entry.category) ?? new Prisma.Decimal(0)).plus(entry.amount));
    }
    return [...totals.entries()]
      .map(([category, amount]) => ({ category, amount: amount.toFixed(2) }))
      .sort((a, b) => Number(b.amount) - Number(a.amount));
  }
}
