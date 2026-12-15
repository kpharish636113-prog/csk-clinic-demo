import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export enum AdministrationRoute {
  ORAL = 'Oral',
  IM = 'IM',
  IV = 'IV',
  SC = 'SC',
  TOPICAL = 'Topical',
  EYE_DROPS = 'Eye Drops',
  EAR_DROPS = 'Ear Drops',
  NASAL = 'Nasal',
  INHALATION = 'Inhalation',
  SUBCUTANEOUS = 'Subcutaneous',
  INTRADERMAL = 'Intradermal',
  OTHER = 'Other',
}

export enum FoodTiming {
  BEFORE = 'Before food',
  AFTER = 'After food',
  WITH = 'With food',
  ANY = 'Any time',
  BEFORE_AC = 'Before Food (AC)',
  AFTER_PC = 'After Food (PC)',
  EMPTY_STOMACH = 'Empty Stomach',
  BEFORE_BREAKFAST = 'Before Breakfast',
  AFTER_BREAKFAST = 'After Breakfast',
  BEDTIME = 'At Bedtime',
}

export enum FluidType {
  RL = 'RL',
  NS = 'NS',
  D25 = '25D',
  DNS = 'DNS',
  OTHER = 'Other',
}

export enum InvestigationCategory {
  BLOOD = 'Blood test',
  URINE = 'Urine test',
  XRAY = 'X-ray',
  ECG = 'ECG',
  SCAN = 'Scan',
  OTHER = 'Custom investigation',
}

export class PrescriptionMedicationDto {
  @IsOptional()
  @IsUUID()
  medicineId?: string;

  @ValidateIf((item: PrescriptionMedicationDto) => !item.medicineId)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  genericName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  brand?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  manufacturer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  strength?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  dosage!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  frequency!: string;

  @IsOptional()
  @IsEnum(AdministrationRoute)
  route?: AdministrationRoute;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  combination?: string;

  @IsOptional()
  @IsBoolean()
  morning?: boolean;

  @IsOptional()
  @IsBoolean()
  afternoon?: boolean;

  @IsOptional()
  @IsBoolean()
  evening?: boolean;

  @IsOptional()
  @IsBoolean()
  night?: boolean;

  @IsOptional()
  @IsEnum(FoodTiming)
  foodTiming?: FoodTiming;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  durationDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  instructions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  startFrom?: string;
}

export class IntravenousFluidDto {
  @IsEnum(FluidType)
  type!: FluidType;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10000)
  quantityMl!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  flowRate!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  duration!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  instructions?: string;
}

export class InvestigationDto {
  @IsEnum(InvestigationCategory)
  category!: InvestigationCategory;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  instructions?: string;
}

export class ReferralDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  hospitalName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  doctorName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class CreateConsultationPrescriptionDto {
  @IsOptional()
  @IsUUID()
  encounterId?: string;

  @IsDateString()
  visitDate!: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  doctorName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  diagnosisName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  symptoms?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  clinicalObservations?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  doctorNotes?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => PrescriptionMedicationDto)
  injections?: PrescriptionMedicationDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => PrescriptionMedicationDto)
  nebulizations?: PrescriptionMedicationDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PrescriptionMedicationDto)
  tablets?: PrescriptionMedicationDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => IntravenousFluidDto)
  ivFluids?: IntravenousFluidDto[];

  @IsOptional()
  @IsDateString()
  nextVisitDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  followUpInstructions?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InvestigationDto)
  investigations?: InvestigationDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => ReferralDto)
  referral?: ReferralDto;
}

export class DispensePrescriptionMedicationDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  quantity!: number;
}
