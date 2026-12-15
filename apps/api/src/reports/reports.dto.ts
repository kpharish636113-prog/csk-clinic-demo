import { IsOptional, IsDateString } from 'class-validator';

export class ReportsOverviewQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
