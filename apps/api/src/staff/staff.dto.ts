import { Type } from 'class-transformer';
import {
  ArrayUnique,
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Matches,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  Gender,
  StaffAttendanceStatus,
  StaffEmploymentType,
  StaffLeaveStatus,
  StaffLeaveType,
  StaffStatus,
} from '@prisma/client';
import { STAFF_ACTIONS, STAFF_MODULES } from './staff-permissions';

const DEPARTMENTS = [
  'Administration',
  'Front Office',
  'Clinical',
  'Nursing',
  'Pharmacy',
  'Laboratory',
  'Accounts',
  'Operations',
  'Other',
];

export class CreateStaffDto {
  @IsString() @MinLength(1) @MaxLength(80) firstName!: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsOptional() @IsString() dateOfBirth?: string;
  @IsOptional() @IsEnum(Gender) gender?: Gender;
  @IsString() @MinLength(7) @MaxLength(25) phone!: string;
  @IsOptional() @IsEmail() @MaxLength(120) email?: string;
  @IsOptional() @IsString() @MaxLength(500) address?: string;
  @IsOptional() @IsString() @MaxLength(3_000_000) photoDataUrl?: string;
  @IsOptional() @IsString() @MaxLength(1_500_000) signatureDataUrl?: string;
  @IsString() @MinLength(1) @MaxLength(100) jobTitle!: string;
  @IsIn(DEPARTMENTS) department!: string;
  @IsUUID() roleId!: string;
  @IsString() joiningDate!: string;
  @IsEnum(StaffEmploymentType) employmentType!: StaffEmploymentType;
  @IsOptional() @IsEnum(StaffStatus) status?: StaffStatus;
  @IsOptional() @IsUUID() reportingManagerId?: string;
  @IsOptional() @IsBoolean() loginAccess?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true })
  additionalRoleIds?: string[];
}

export class UpdateStaffDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsOptional() @IsString() dateOfBirth?: string | null;
  @IsOptional() @IsEnum(Gender) gender?: Gender | null;
  @IsOptional() @IsString() @MinLength(7) @MaxLength(25) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(120) email?: string | null;
  @IsOptional() @IsString() @MaxLength(500) address?: string | null;
  @IsOptional() @IsString() @MaxLength(3_000_000) photoDataUrl?: string | null;
  @IsOptional() @IsString() @MaxLength(1_500_000) signatureDataUrl?: string | null;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) jobTitle?: string;
  @IsOptional() @IsIn(DEPARTMENTS) department?: string;
  @IsOptional() @IsUUID() roleId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true })
  additionalRoleIds?: string[];
  @IsOptional() @IsString() joiningDate?: string;
  @IsOptional() @IsEnum(StaffEmploymentType) employmentType?: StaffEmploymentType;
  @IsOptional() @IsEnum(StaffStatus) status?: StaffStatus;
  @IsOptional() @IsUUID() reportingManagerId?: string | null;
}

export class StaffRolePermissionDto {
  @IsIn(STAFF_MODULES.map((module) => module.key)) moduleKey!: string;
  @IsIn(STAFF_ACTIONS) actionKey!: string;
  @IsBoolean() enabled!: boolean;
}

export class StaffUserPermissionOverrideEntryDto {
  @IsIn(STAFF_MODULES.map((module) => module.key)) moduleKey!: string;
  @IsIn(STAFF_ACTIONS) actionKey!: string;
  @IsOptional() @IsBoolean() allowed?: boolean;
}

export class StaffUserPermissionOverrideDto {
  @IsArray() @ArrayMaxSize(STAFF_MODULES.length * STAFF_ACTIONS.length)
  @ValidateNested({ each: true }) @Type(() => StaffUserPermissionOverrideEntryDto)
  permissions!: StaffUserPermissionOverrideEntryDto[];
}

export class CreateStaffRoleDto {
  @IsString() @MinLength(2) @MaxLength(60) name!: string;
  @IsArray() @ArrayMaxSize(STAFF_MODULES.length * STAFF_ACTIONS.length)
  @ValidateNested({ each: true }) @Type(() => StaffRolePermissionDto)
  permissions!: StaffRolePermissionDto[];
}

export class UpdateStaffRoleDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) name?: string;
  @IsArray() @ArrayMaxSize(STAFF_MODULES.length * STAFF_ACTIONS.length)
  @ValidateNested({ each: true }) @Type(() => StaffRolePermissionDto)
  permissions!: StaffRolePermissionDto[];
}

export class StaffAttendanceCorrectionDto {
  @IsEnum(StaffAttendanceStatus) status!: StaffAttendanceStatus;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

export class StaffAttendanceEntryDto {
  @IsUUID() staffId!: string;
  @IsEnum(StaffAttendanceStatus) status!: StaffAttendanceStatus;
  @IsOptional() @IsString() @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/) checkInTime?: string | null;
  @IsOptional() @IsString() @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/) checkOutTime?: string | null;
  @IsOptional() @IsString() @MaxLength(500) notes?: string | null;
}

export class BulkStaffAttendanceDto {
  @IsString() date!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500)
  @ValidateNested({ each: true }) @Type(() => StaffAttendanceEntryDto)
  items!: StaffAttendanceEntryDto[];
}

export class CreateStaffLeaveDto {
  @IsOptional() @IsUUID() staffId?: string;
  @IsEnum(StaffLeaveType) leaveType!: StaffLeaveType;
  @IsString() startDate!: string;
  @IsString() endDate!: string;
  @IsString() @MinLength(3) @MaxLength(2000) reason!: string;
  @IsOptional() @IsString() @MaxLength(180) supportingDocumentName?: string;
  @IsOptional() @IsString() @MaxLength(120) supportingDocumentType?: string;
  @IsOptional() @IsString() @MaxLength(3_000_000) supportingDocumentData?: string;
}

export class ReviewStaffLeaveDto {
  @IsEnum(StaffLeaveStatus) status!: StaffLeaveStatus;
  @IsOptional() @IsString() @MaxLength(1000) rejectionRemarks?: string;
}

export class AcceptStaffInvitationDto {
  @IsString() @MinLength(32) @MaxLength(256) token!: string;
  @IsString() @MinLength(12) @MaxLength(128) password!: string;
}

export class StaffLoginAccessDto {
  @IsBoolean() enabled!: boolean;
}

export class StaffListQueryDto {
  @IsOptional() @IsString() @MaxLength(120) search?: string;
  @IsOptional() @IsEnum(StaffStatus) status?: StaffStatus;
  @IsOptional() @IsUUID() roleId?: string;
  @IsOptional() @IsString() @MaxLength(50) department?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsIn(['asc', 'desc']) sortOrder?: 'asc' | 'desc';
}

export class StaffDateQueryDto {
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
  @IsOptional() @IsUUID() staffId?: string;
  @IsOptional() @IsString() module?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
