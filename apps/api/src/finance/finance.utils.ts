import { BadRequestException } from '@nestjs/common';
import { FinanceAccountType, Prisma } from '@prisma/client';

export const RECEIPTS_ACCOUNT_NAME = 'Clinic receipts';

export interface FinancePeriod {
  month: string;
  start: Date;
  nextMonth: Date;
  daysInMonth: number;
}

export function financePeriod(value?: string): FinancePeriod {
  const month = value || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new BadRequestException('Month must use YYYY-MM format.');
  }
  const [year, monthNumber] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, monthNumber - 1, 1));
  const nextMonth = new Date(Date.UTC(year, monthNumber, 1));
  return {
    month,
    start,
    nextMonth,
    daysInMonth: (nextMonth.getTime() - start.getTime()) / 86400000,
  };
}

export function isoDate(value: string, label = 'Date'): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(`${label} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${label} must be a valid date.`);
  }
  return date;
}

export function dateInTimezone(value: Date, timeZone: string): Date {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(value);
    const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
    return isoDate(`${fields.year}-${fields.month}-${fields.day}`);
  } catch {
    throw new BadRequestException('The clinic timezone is invalid. Update clinic settings and retry.');
  }
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculatePayroll(
  basePay: number,
  allowances: number,
  deductions: number,
  unpaidLeaveDays: number,
  daysInMonth: number,
) {
  const leaveDeduction = roundMoney((basePay / daysInMonth) * unpaidLeaveDays);
  const netPay = roundMoney(Math.max(0, basePay + allowances - deductions - leaveDeduction));
  return { leaveDeduction, netPay };
}

export async function ensureClinicReceiptsAccount(
  transaction: Prisma.TransactionClient,
  clinicId: string,
) {
  return transaction.financeAccount.upsert({
    where: { clinicId_name: { clinicId, name: RECEIPTS_ACCOUNT_NAME } },
    create: {
      clinicId,
      name: RECEIPTS_ACCOUNT_NAME,
      accountType: FinanceAccountType.CASH,
      openingBalance: new Prisma.Decimal(0),
    },
    update: {},
  });
}
