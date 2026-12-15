import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { NurseAllergyStatus, NurseIntakeStatus } from '@prisma/client';

export class SaveNurseIntakeDto {
  @IsEnum(NurseIntakeStatus)
  status!: 'DRAFT' | 'SUBMITTED';

  @IsString()
  @MaxLength(1000)
  chiefComplaint!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  onset?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  symptoms?: string;

  @IsEnum(NurseAllergyStatus)
  allergyStatus!: NurseAllergyStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  allergyDetails?: string;

  @IsBoolean()
  medicationsReviewed!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  medicationNotes?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  painScore?: number;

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
  @IsInt()
  @Min(20)
  @Max(250)
  pulseBpm?: number;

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
  @IsString()
  @MaxLength(2000)
  nurseNotes?: string;
}
