import {
  FinanceAccountType,
  FinanceEntryCategory,
  FinanceEntryStatus,
  FinanceEntryType,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const MAX_AMOUNT = 9999999999.99;
const EXPENSE_CATEGORIES = [
  FinanceEntryCategory.OFFICE_EXPENSE,
  FinanceEntryCategory.RENT,
  FinanceEntryCategory.UTILITIES,
  FinanceEntryCategory.SUPPLIES,
  FinanceEntryCategory.EQUIPMENT,
  FinanceEntryCategory.OTHER_EXPENSE,
];

export class FinanceMonthQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month?: string;
}

export class FinanceLedgerQueryDto extends FinanceMonthQueryDto {
  @IsOptional() @IsEnum(FinanceEntryType) entryType?: FinanceEntryType;
  @IsOptional() @IsEnum(FinanceEntryCategory) category?: FinanceEntryCategory;
  @IsOptional() @IsIn(['true']) officeExpenses?: 'true';
  @IsOptional() @IsEnum(FinanceEntryStatus) status?: FinanceEntryStatus;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @Type(() => Number) @IsNumber() page?: number;
  @IsOptional() @Type(() => Number) @IsNumber() limit?: number;
}

export class CreateFinanceAccountDto {
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @IsEnum(FinanceAccountType) accountType!: FinanceAccountType;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(-MAX_AMOUNT) @Max(MAX_AMOUNT)
  openingBalance?: number;
}

export class UpdateFinanceAccountDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsEnum(FinanceAccountType) accountType?: FinanceAccountType;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class CreateFinanceEntryDto {
  @IsEnum(FinanceEntryType) entryType!: FinanceEntryType;
  @IsEnum(FinanceEntryCategory) category!: FinanceEntryCategory;
  @IsUUID() accountId!: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_AMOUNT) amount!: number;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) entryDate!: string;
  @IsString() @MinLength(2) @MaxLength(240) description!: string;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
}

export class CreateFinanceExpenseDto {
  @IsEnum(FinanceEntryCategory)
  @IsIn(EXPENSE_CATEGORIES)
  category!: FinanceEntryCategory;
  @IsUUID() accountId!: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_AMOUNT) amount!: number;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) entryDate!: string;
  @IsString() @MinLength(2) @MaxLength(240) description!: string;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
}

export class SavePayrollDto extends FinanceMonthQueryDto {
  @IsUUID() staffId!: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_AMOUNT) basePay!: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_AMOUNT) allowances!: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_AMOUNT) deductions!: number;
}

export class PayPayrollDto {
  @IsUUID() accountId!: string;
}
