import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { LabProcedureStatus, LabSampleStatus } from '@prisma/client';

export class CreateLabOrderDto {
  @IsUUID()
  patientId!: string;

  @IsUUID()
  encounterId!: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  instructions?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  billable = true;
}

export class UpdateLabOrderDto {
  @IsOptional()
  @IsEnum(LabProcedureStatus)
  status?: LabProcedureStatus;

  @IsOptional()
  @IsEnum(LabSampleStatus)
  sampleStatus?: LabSampleStatus;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  resultText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  reportFileName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reportFileType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2_800_000)
  reportFileData?: string;
}
