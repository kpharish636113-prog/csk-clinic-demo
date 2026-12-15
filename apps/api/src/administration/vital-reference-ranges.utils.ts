import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const VITAL_METRICS = new Set([
  'systolicMmHg',
  'diastolicMmHg',
  'pulseBpm',
  'temperatureC',
  'respiratoryRateBpm',
  'spo2Percent',
  'heightCm',
  'weightKg',
  'bmi',
  'cbgMgDl',
]);

export function normalizeVitalReferenceRanges(value: unknown[]): Prisma.InputJsonArray {
  const ranges = value.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new BadRequestException(`Reference range ${index + 1} must be an object.`);
    }
    const range = entry as Record<string, unknown>;
    const { metric, minAgeYears, maxAgeYears, low, high } = range;
    if (typeof metric !== 'string' || !VITAL_METRICS.has(metric)) {
      throw new BadRequestException(`Reference range ${index + 1} has an unsupported vital metric.`);
    }
    if (
      typeof minAgeYears !== 'number' ||
      typeof maxAgeYears !== 'number' ||
      !Number.isFinite(minAgeYears) ||
      !Number.isFinite(maxAgeYears) ||
      minAgeYears < 0 ||
      maxAgeYears > 130 ||
      minAgeYears > maxAgeYears
    ) {
      throw new BadRequestException(`Reference range ${index + 1} must have valid ages between 0 and 130 years.`);
    }
    if (
      typeof low !== 'number' ||
      typeof high !== 'number' ||
      !Number.isFinite(low) ||
      !Number.isFinite(high) ||
      low >= high
    ) {
      throw new BadRequestException(`Reference range ${index + 1} must have a lower and higher value.`);
    }
    return { metric, minAgeYears, maxAgeYears, low, high };
  });

  const grouped = new Map<string, typeof ranges>();
  for (const range of ranges) {
    const group = grouped.get(range.metric) || [];
    group.push(range);
    grouped.set(range.metric, group);
  }
  for (const [metric, group] of grouped) {
    group.sort((left, right) => left.minAgeYears - right.minAgeYears);
    for (let index = 1; index < group.length; index += 1) {
      if (group[index].minAgeYears <= group[index - 1].maxAgeYears) {
        throw new BadRequestException(`Age ranges for ${metric} must not overlap.`);
      }
    }
  }
  return ranges as Prisma.InputJsonArray;
}
