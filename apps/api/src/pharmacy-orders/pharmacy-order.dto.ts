import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PharmacyOrderChannel, PharmacyOrderStatus } from '@prisma/client';

export class PharmacyOrderLineDto {
  @IsUUID()
  medicineId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  quantity!: number;
}

export class CreatePharmacyOrderDto {
  @IsUUID()
  patientId!: string;

  @IsEnum(PharmacyOrderChannel)
  channel!: PharmacyOrderChannel;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PharmacyOrderLineDto)
  items!: PharmacyOrderLineDto[];
}

export class UpdatePharmacyOrderStatusDto {
  @IsEnum(PharmacyOrderStatus)
  status!: PharmacyOrderStatus;
}
