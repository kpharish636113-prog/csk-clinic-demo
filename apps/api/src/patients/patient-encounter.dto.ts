import { Type } from 'class-transformer';
import {
  EncounterStatus,
  EncounterType,
} from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreatePatientEncounterDto {
  @IsEnum(EncounterType)
  encounterType!: EncounterType;

  @IsDateString()
  visitDate!: string;

  @IsString()
  @MaxLength(160)
  doctorName!: string;

  @IsOptional()
  @IsUUID()
  queueTokenId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  symptoms?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  consultationNotes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  diagnosis?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  bloodPressure?: string;

  @IsOptional()
  @Type(() => Number)
  @Min(25)
  @Max(45)
  temperatureC?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  @Max(100)
  spo2Percent?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  @Max(1000)
  cbgMgDl?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  @Max(500)
  weightKg?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  @Max(300)
  heightCm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(20)
  @Max(250)
  pulseBpm?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  knownCase?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  investigationAdvice?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  referralDetails?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  prescriptions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  tests?: string;

  @IsOptional()
  @IsDateString()
  followUpDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  followUpInstructions?: string;

  @IsOptional()
  @IsDateString()
  admittedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  ward?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  bed?: string;
}

export class UpdatePatientEncounterDto {
  @IsOptional()
  @IsEnum(EncounterStatus)
  status?: EncounterStatus;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  doctorName?: string;

  @IsOptional()
  @IsDateString()
  visitDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  symptoms?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  consultationNotes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  diagnosis?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  bloodPressure?: string;

  @IsOptional()
  @Type(() => Number)
  @Min(25)
  @Max(45)
  temperatureC?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  @Max(100)
  spo2Percent?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  @Max(1000)
  cbgMgDl?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  @Max(500)
  weightKg?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  @Max(300)
  heightCm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(20)
  @Max(250)
  pulseBpm?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  knownCase?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  investigationAdvice?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  referralDetails?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  prescriptions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  tests?: string;

  @IsOptional()
  @IsDateString()
  followUpDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  followUpInstructions?: string;

  @IsOptional()
  @IsDateString()
  admittedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  ward?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  bed?: string;
}
