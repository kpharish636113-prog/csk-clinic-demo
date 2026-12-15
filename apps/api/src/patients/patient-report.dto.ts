import { IsDateString, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreatePatientReportDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsDateString()
  reportDate?: string;

  @IsString()
  @MaxLength(255)
  fileName!: string;

  @IsString()
  @MaxLength(100)
  mimeType!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(3000000)
  fileDataUrl!: string;
}
