import { Gender, PatientStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Matches,
  IsDateString,
  IsObject,
  ValidateNested,
} from 'class-validator';

export class CreatePatientDto {
  @IsOptional()
  @IsBoolean()
  duplicateConfirmed?: boolean;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullName!: string;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(130)
  ageAtRegistration?: number | null;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @IsString()
  @Matches(/^(?:\+91[\s-]?)?[6-9](?:[\s-]?\d){9}$/, {
    message: 'Enter a valid Indian mobile number.',
  })
  mobile!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(6)
  @Matches(/^(?:\d{6})?$/)
  postalCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  relationToAccount?: string;

  @IsOptional()
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  emergencyContact?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  emergencyContactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  emergencyContactRelationship?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(?:\+91[\s-]?)?[6-9](?:[\s-]?\d){9}$/)
  emergencyPhone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  occupation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  maritalStatus?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  preferredLanguage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  insuranceProvider?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  insuranceNumber?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999)
  insuranceSumInsured?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(60_000)
  @Matches(/^(?:data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2})?$/)
  profilePhotoDataUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  bloodGroup?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  allergies?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  medicalHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  surgicalHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  familyHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  personalHistoryText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  currentMedications?: string;

}

export class UpdatePatientDto {
  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullName?: string;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(130)
  ageAtRegistration?: number | null;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @IsOptional()
  @IsString()
  @Matches(/^(?:\+91[\s-]?)?[6-9](?:[\s-]?\d){9}$/, {
    message: 'Enter a valid Indian mobile number.',
  })
  mobile?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(6)
  @Matches(/^(?:\d{6})?$/)
  postalCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  relationToAccount?: string;

  @IsOptional()
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  emergencyContact?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  emergencyContactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  emergencyContactRelationship?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(?:\+91[\s-]?)?[6-9](?:[\s-]?\d){9}$/)
  emergencyPhone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  occupation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  maritalStatus?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  preferredLanguage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  insuranceProvider?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  insuranceNumber?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999)
  insuranceSumInsured?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(60_000)
  @Matches(/^(?:data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2})?$/)
  profilePhotoDataUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  bloodGroup?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  allergies?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  medicalHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  surgicalHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  familyHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  personalHistoryText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  currentMedications?: string;

  @IsOptional()
  @IsEnum(PatientStatus)
  status?: PatientStatus;
}

export class ListPatientsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsEnum(PatientStatus)
  status?: PatientStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class PatientDashboardStatsQueryDto {
  @IsOptional()
  @IsDateString()
  date?: string;
}

export class PatientDraftPayloadDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  fullName?: string;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(130)
  ageAtRegistration?: number;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  mobile?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(6)
  @Matches(/^(?:\d{6})?$/)
  postalCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  relationToAccount?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  emergencyContact?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  emergencyContactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  emergencyContactRelationship?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  emergencyPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  occupation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  maritalStatus?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  preferredLanguage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  insuranceProvider?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  insuranceNumber?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999)
  insuranceSumInsured?: number;

  @IsOptional()
  @IsString()
  @MaxLength(60_000)
  @Matches(/^(?:data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2})?$/)
  profilePhotoDataUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  bloodGroup?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  allergies?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  medicalHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  surgicalHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  familyHistory?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  personalHistoryText?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  currentMedications?: string;
}

export class SavePatientDraftDto {
  @IsObject()
  @ValidateNested()
  @Type(() => PatientDraftPayloadDto)
  payload!: PatientDraftPayloadDto;
}

