import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { MedicalConditionStatus } from '@prisma/client';

const FAMILY_RELATIONSHIPS = [
  'Father',
  'Mother',
  'Brother',
  'Sister',
  'Husband',
  'Wife',
  'Son',
  'Daughter',
  'Grandfather',
  'Grandmother',
  'Other',
] as const;

export class CreateMedicalConditionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @Transform(({ value }) => Array.isArray(value)
    ? value.map((condition) => typeof condition === 'string' ? condition.trim() : condition)
    : value)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  @MaxLength(160, { each: true })
  conditions!: string[];

  @IsOptional()
  @IsDateString()
  diagnosedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  currentMedication?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  previousTreatment?: string;

  @IsOptional()
  @IsEnum(MedicalConditionStatus)
  status?: MedicalConditionStatus;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  doctorRemarks?: string;
}

export class UpdateMedicalConditionDto {
  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  condition?: string;

  @IsOptional()
  @IsDateString()
  diagnosedAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  currentMedication?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  previousTreatment?: string | null;

  @IsOptional()
  @IsEnum(MedicalConditionStatus)
  status?: MedicalConditionStatus;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  doctorRemarks?: string | null;
}

export class CreateFamilyHistoryMemberDto {
  @IsEnum(FAMILY_RELATIONSHIPS)
  relationship!: (typeof FAMILY_RELATIONSHIPS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  customRelationship?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(130)
  ageAtDiagnosis?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @Transform(({ value }) => Array.isArray(value)
    ? value.map((condition) => typeof condition === 'string' ? condition.trim() : condition)
    : value)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  @MaxLength(160, { each: true })
  conditions!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  remarks?: string;
}

export class UpdateFamilyHistoryMemberDto {
  @IsOptional()
  @IsEnum(FAMILY_RELATIONSHIPS)
  relationship?: (typeof FAMILY_RELATIONSHIPS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  customRelationship?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(130)
  ageAtDiagnosis?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @Transform(({ value }) => Array.isArray(value)
    ? value.map((condition) => typeof condition === 'string' ? condition.trim() : condition)
    : value)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  @MaxLength(160, { each: true })
  conditions?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  remarks?: string | null;
}

export class UpdatePersonalHistoryDto {
  @IsOptional()
  @IsBoolean()
  alcohol?: boolean | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  alcoholFrequency?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  alcoholQuantity?: string | null;

  @IsOptional()
  @IsBoolean()
  smoking?: boolean | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  smokingDuration?: string | null;

  @IsOptional()
  @IsBoolean()
  tobaccoChewing?: boolean | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  tobaccoDuration?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  coffeePerDay?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  teaPerDay?: number | null;

  @IsOptional()
  @IsBoolean()
  sleepAdequate?: boolean | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  @Max(24)
  sleepingHours?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  otherHabits?: string | null;
}

export enum MenstrualCycle {
  REGULAR = 'REGULAR',
  IRREGULAR = 'IRREGULAR',
}

export class UpdateFemaleHistoryDto {
  @IsOptional()
  @IsEnum(MenstrualCycle)
  menstrualCycle?: MenstrualCycle | null;

  @IsOptional()
  @IsDateString()
  lastMenstrualPeriod?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  cycleDurationDays?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  menstrualComplaints?: string | null;

  @IsOptional()
  @IsBoolean()
  whiteDischarge?: boolean | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  dischargeDuration?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  associatedSymptoms?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  doctorRemarks?: string | null;
}
