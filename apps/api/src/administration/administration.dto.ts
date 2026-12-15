import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { UserRole } from '@prisma/client';

export enum ClinicFormOptionCategory {
  ALLERGIES = 'allergies',
  CHRONIC_CONDITIONS = 'chronicConditions',
  FAMILY_HISTORY_CONDITIONS = 'familyHistoryConditions',
  PERSONAL_HISTORY = 'personalHistory',
  PRESCRIPTION_FREQUENCIES = 'prescriptionFrequencies',
  FREQUENCY_SUGGESTIONS = 'frequencySuggestions',
  PRESCRIPTION_INSTRUCTIONS = 'prescriptionInstructions',
}

export class UpdateClinicSettingsDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(100) timezone?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(120) email?: string;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(100) practitionerName?: string;
  @IsOptional() @IsString() @MaxLength(60) registrationNumber?: string;
  @IsOptional() @IsString() @MaxLength(40) taxId?: string;
  @IsOptional() @IsString() @MaxLength(10) currency?: string;
  @IsOptional() @IsString() @MaxLength(200) invoiceFooter?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) vitalReferenceRanges?: unknown[];
}

export class ClinicFormOptionDto {
  @IsOptional() @IsUUID() id?: string;
  @IsEnum(ClinicFormOptionCategory) category!: ClinicFormOptionCategory;
  @IsString() @MinLength(1) @MaxLength(120) label!: string;
  @IsOptional() @IsString() @MaxLength(120) value?: string;
  @IsBoolean() active!: boolean;
  @IsInt() @Min(0) @Max(9999) sortOrder!: number;
}

export class UpdateClinicFormOptionsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => ClinicFormOptionDto)
  items!: ClinicFormOptionDto[];
}

export class CreateClinicUserDto {
  @IsEmail() @MaxLength(120) email!: string;
  @IsString() @MinLength(12) @MaxLength(128) password!: string;
  @IsEnum(UserRole) role!: UserRole;
}

export class UpdateClinicUserDto {
  @IsOptional() @IsEnum(UserRole) role?: UserRole;
  @IsOptional() @IsBoolean() active?: boolean;
}
