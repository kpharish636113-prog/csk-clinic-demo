import { BadRequestException } from '@nestjs/common';
import { HeightUnit, Prisma, TemperatureUnit, WeightUnit } from '@prisma/client';
import { CreatePatientVitalsDto } from './patient-vitals.dto';

type NormalizedPatientVitals = Pick<
  Prisma.PatientVitalsUncheckedCreateInput,
  | 'systolicMmHg'
  | 'diastolicMmHg'
  | 'pulseBpm'
  | 'respiratoryRateBpm'
  | 'temperatureC'
  | 'temperatureF'
  | 'temperatureEnteredUnit'
  | 'spo2Percent'
  | 'cbgMgDl'
  | 'heightCm'
  | 'heightEnteredValue'
  | 'heightEnteredUnit'
  | 'weightKg'
  | 'weightEnteredValue'
  | 'weightEnteredUnit'
  | 'bmi'
>;

export function normalizePatientVitals(input: CreatePatientVitalsDto): NormalizedPatientVitals {
  const hasTemperature = input.temperatureValue != null;
  const hasTemperatureUnit = input.temperatureUnit != null;
  if (hasTemperature !== hasTemperatureUnit) {
    throw new BadRequestException('Temperature value and unit must be supplied together.');
  }
  if (
    input.systolicMmHg != null &&
    input.diastolicMmHg != null &&
    input.systolicMmHg <= input.diastolicMmHg
  ) {
    throw new BadRequestException('Systolic pressure must be greater than diastolic pressure.');
  }
  if ((input.systolicMmHg == null) !== (input.diastolicMmHg == null)) {
    throw new BadRequestException('Both systolic and diastolic blood pressure are required.');
  }
  if (
    input.respiratoryRateBpm != null &&
    (!Number.isInteger(input.respiratoryRateBpm) || input.respiratoryRateBpm < 0 || input.respiratoryRateBpm > 200)
  ) {
    throw new BadRequestException('Respiratory rate must be a whole number between 0 and 200.');
  }

  const height = normalizeHeight(input);
  const weight = normalizeWeight(input);
  const hasReadings = [
    input.systolicMmHg,
    input.diastolicMmHg,
    input.pulseBpm,
    input.respiratoryRateBpm,
    input.temperatureValue,
    input.spo2Percent,
    input.cbgMgDl,
    height.heightCm,
    weight.weightKg,
  ].some((value) => value != null);
  if (!hasReadings) throw new BadRequestException('Enter at least one vital reading.');

  let temperatureC: number | undefined;
  let temperatureF: number | undefined;
  if (input.temperatureValue != null && input.temperatureUnit != null) {
    if (input.temperatureUnit === TemperatureUnit.FAHRENHEIT) {
      temperatureF = input.temperatureValue;
      temperatureC = roundToTwo((temperatureF - 32) * 5 / 9);
    } else {
      temperatureC = input.temperatureValue;
      temperatureF = roundToTwo((temperatureC * 9 / 5) + 32);
    }
    if (temperatureC < 0 || temperatureC > 60) {
      throw new BadRequestException('Temperature must be within a valid clinical range.');
    }
  }

  const bmi = height.heightCm != null && weight.weightKg != null
    ? roundToTwo(weight.weightKg / ((height.heightCm / 100) ** 2))
    : undefined;

  return {
    systolicMmHg: input.systolicMmHg,
    diastolicMmHg: input.diastolicMmHg,
    pulseBpm: input.pulseBpm,
    respiratoryRateBpm: input.respiratoryRateBpm,
    temperatureC,
    temperatureF,
    temperatureEnteredUnit: input.temperatureUnit,
    spo2Percent: input.spo2Percent,
    cbgMgDl: input.cbgMgDl,
    ...height,
    ...weight,
    bmi,
  };
}

function normalizeHeight(input: CreatePatientVitalsDto) {
  if (input.heightUnit != null) {
    if (input.heightCm != null) {
      throw new BadRequestException('Use either the height input unit or centimeters, not both.');
    }
    if (input.heightUnit === HeightUnit.CENTIMETERS) {
      const value = input.heightValue;
      if (value == null || input.heightFeet != null || input.heightInches != null) {
        throw new BadRequestException('Enter a height in centimeters.');
      }
      return {
        heightCm: value,
        heightEnteredValue: String(value),
        heightEnteredUnit: HeightUnit.CENTIMETERS,
      };
    }
    if (input.heightValue != null) {
      throw new BadRequestException('Enter feet and inches for this height unit.');
    }
    const feet = input.heightFeet ?? 0;
    const inches = input.heightInches ?? 0;
    if (input.heightFeet == null && input.heightInches == null) {
      throw new BadRequestException('Enter a height in feet and inches.');
    }
    if (inches >= 12) {
      throw new BadRequestException('Height inches must be less than 12.');
    }
    const totalInches = feet * 12 + inches;
    const heightCm = roundToTwo(totalInches * 2.54);
    if (heightCm < 20 || heightCm > 300) {
      throw new BadRequestException('Height must convert to between 20 and 300 cm.');
    }
    return {
      heightCm,
      heightEnteredValue: `${feet} ft ${inches} in`,
      heightEnteredUnit: HeightUnit.FEET_INCHES,
    };
  }
  if (input.heightValue != null || input.heightFeet != null || input.heightInches != null) {
    throw new BadRequestException('Select a height input unit.');
  }
  return input.heightCm == null
    ? { heightCm: undefined, heightEnteredValue: undefined, heightEnteredUnit: undefined }
    : {
        heightCm: input.heightCm,
        heightEnteredValue: String(input.heightCm),
        heightEnteredUnit: HeightUnit.CENTIMETERS,
      };
}

function normalizeWeight(input: CreatePatientVitalsDto) {
  if (input.weightUnit != null) {
    if (input.weightKg != null || input.weightValue == null) {
      throw new BadRequestException('Enter a weight value with its input unit.');
    }
    const weightKg = input.weightUnit === WeightUnit.POUNDS
      ? roundToTwo(input.weightValue / 2.2046226218)
      : input.weightValue;
    if (weightKg < 0.1 || weightKg > 1000) {
      throw new BadRequestException('Weight must convert to between 0.1 and 1000 kg.');
    }
    return {
      weightKg,
      weightEnteredValue: input.weightValue,
      weightEnteredUnit: input.weightUnit,
    };
  }
  if (input.weightValue != null) {
    throw new BadRequestException('Select a weight input unit.');
  }
  return input.weightKg == null
    ? { weightKg: undefined, weightEnteredValue: undefined, weightEnteredUnit: undefined }
    : {
        weightKg: input.weightKg,
        weightEnteredValue: input.weightKg,
        weightEnteredUnit: WeightUnit.KILOGRAMS,
      };
}

function roundToTwo(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
