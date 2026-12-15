import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class AuditQueryDto {
  @IsOptional() @IsString() @MaxLength(120) search?: string;
  @IsOptional() @IsString() @MaxLength(120) employeeId?: string;
  @IsOptional() @IsString() @MaxLength(80) module?: string;
  @IsOptional() @IsString() @MaxLength(120) action?: string;
  @IsOptional() @IsString() @MaxLength(20) result?: string;
  @IsOptional() @IsString() @MaxLength(80) recordType?: string;
  @IsOptional() @IsString() @MaxLength(120) recordId?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
  @IsOptional() @Transform(({ value }) => Number(value)) @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Transform(({ value }) => Number(value)) @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class AddInvestigationNoteDto {
  @IsString() @MinLength(2) @MaxLength(4000) note!: string;
}
