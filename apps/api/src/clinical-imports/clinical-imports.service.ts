import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ClinicalImportsService {
  constructor(private readonly prisma: PrismaService) {}

  async listDiagnoses(user: AuthenticatedUser) {
    const diagnoses = await this.prisma.diagnosis.findMany({
      where: { clinicId: user.clinicId, active: true },
      include: { aliases: true },
      orderBy: { name: 'asc' },
    });
    if (diagnoses.length) return diagnoses;
    const defaults = [
      { name: 'Viral Fever', icdCode: 'R50.9', aliases: ['Viral', 'Fev', 'Fever'] },
      { name: 'Acute Gastritis', icdCode: 'K29.70', aliases: ['Gastritis', 'Gas'] },
      { name: 'UTI', icdCode: 'N39.0', aliases: ['Urinary Tract Infection', 'Urinary infection'] },
    ];
    await this.prisma.$transaction(async (transaction) => {
      for (const diagnosis of defaults) {
        await transaction.diagnosis.create({
          data: {
            clinicId: user.clinicId,
            name: diagnosis.name,
            icdCode: diagnosis.icdCode,
            aliases: {
              create: diagnosis.aliases.map((alias) => ({ clinicId: user.clinicId, alias })),
            },
          },
        });
      }
    });
    return this.prisma.diagnosis.findMany({
      where: { clinicId: user.clinicId, active: true },
      include: { aliases: true },
      orderBy: { name: 'asc' },
    });
  }

  async createDiagnosis(user: AuthenticatedUser, body: { name: string; icdCode?: string; aliases?: string[] }) {
    const name = String(body.name || '').trim();
    if (!name) throw new BadRequestException('Diagnosis name is required.');
    const aliases = [...new Set((body.aliases || []).map((alias) => String(alias).trim()).filter(Boolean))];
    try {
      return await this.prisma.diagnosis.create({
        data: {
          clinicId: user.clinicId,
          name,
          icdCode: body.icdCode?.trim() || null,
          aliases: { create: aliases.map((alias) => ({ clinicId: user.clinicId, alias })) },
        },
        include: { aliases: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('A diagnosis with this name already exists.');
      }
      throw error;
    }
  }

  async importDiagnoses(user: AuthenticatedUser, file?: Express.Multer.File) {
    if (!file?.buffer) throw new BadRequestException('Diagnosis classification file is required.');
    const workbook = XLSX.read(file.buffer, { type: 'buffer', cellDates: false });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new BadRequestException('The diagnosis file has no worksheet.');
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    let created = 0;
    let unchanged = 0;
    for (const row of rows) {
      const name = String(row.name || row.Name || row['Diagnosis Name'] || row.diagnosis || '').trim();
      const icdCode = String(row.code || row.Code || row['ICD Code'] || row.icdCode || '').trim() || null;
      const system = String(row.system || row.System || row.classification || 'ICD').trim();
      const releaseVersion = String(row.release || row.Release || row['Release Version'] || '').trim() || null;
      if (!name) continue;
      const existing = await this.prisma.diagnosis.findFirst({
        where: { clinicId: user.clinicId, name },
        select: { id: true },
      });
      if (existing) {
        unchanged += 1;
        continue;
      }
      await this.prisma.diagnosis.create({
        data: {
          clinicId: user.clinicId,
          name,
          icdCode,
          system,
          releaseVersion,
        },
      });
      created += 1;
    }
    return { created, unchanged, evaluated: rows.length };
  }

  listTemplates(user: AuthenticatedUser) {
    return this.prisma.prescriptionTemplate.findMany({
      where: { clinicId: user.clinicId },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
      orderBy: [{ diagnosis: 'asc' }, { templateNumber: 'asc' }],
    });
  }

  listBundles(user: AuthenticatedUser) {
    return this.prisma.consumableBundle.findMany({
      where: { clinicId: user.clinicId },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { drugOrFluidName: 'asc' },
    });
  }

  async importPrescriptionTemplates(user: AuthenticatedUser, file?: Express.Multer.File) {
    if (!file?.buffer) throw new BadRequestException('Prescription template Excel file is required.');
    const workbook = XLSX.read(file.buffer, { type: 'buffer', cellDates: false });
    const sheet = workbook.Sheets['All Templates (Master)'];
    if (!sheet) throw new BadRequestException('The All Templates (Master) worksheet is required.');
    const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, { header: 1, defval: null });
    const result = { created: 0, unchanged: 0, rejected: 0 };

    const grouped = new Map<string, { diagnosis: string; templateNumber: string; items: Array<Record<string, unknown>> }>();
    for (let index = 2; index < rows.length; index += 1) {
      const row = rows[index];
      if (!row?.[0]) continue;
      const diagnosisRaw = String(row[0]).trim();
      const diagnosis = diagnosisRaw === 'Acute Gastritis (Additional)' ? 'Acute Gastritis' : diagnosisRaw;
      const templateNumber = String(row[1] || '').trim();
      if (!templateNumber) continue;
      const sourceRowKey = `prescription-template:${diagnosis}:${templateNumber}`;
      const sourceNote = row[7] == null ? null : String(row[7]).trim();
      const key = `${diagnosis}|${templateNumber}`;
      if (!grouped.has(key)) grouped.set(key, { diagnosis, templateNumber, items: [] });
      grouped.get(key)?.items.push({
        sortOrder: grouped.get(key)!.items.length,
        medicationName: String(row[2] || '').trim(),
        dosageFrequency: row[3] == null ? null : String(row[3]),
        quantityVolume: row[4] == null ? null : String(row[4]),
        duration: row[5] == null ? null : String(row[5]),
        instructions: row[6] == null ? null : String(row[6]),
        verification: sourceNote,
        sourceRow: index + 1,
      });
    }

    for (const [key, group] of grouped) {
      const [diagnosis, templateNumber] = key.split('|');
      const sourceRowKey = `prescription-template:${diagnosis}:${templateNumber}`;
      const existing = await this.prisma.prescriptionTemplate.findFirst({
        where: { clinicId: user.clinicId, sourceRowKey },
        select: { id: true },
      });
      if (existing) {
        result.unchanged += 1;
        continue;
      }
      const unverified = diagnosis === 'UTI' || group.items.some((item) =>
        String(item.duration || '').toLocaleLowerCase().includes('as directed') ||
        String(item.verification || '').toLocaleLowerCase().includes('verify'),
      );
      await this.prisma.prescriptionTemplate.create({
        data: {
          clinicId: user.clinicId,
          sourceRowKey,
          diagnosis,
          templateNumber,
          name: `${diagnosis} — ${templateNumber}`,
          status: unverified ? 'PENDING_VERIFICATION' : 'DRAFT',
          sourceSheet: 'All Templates (Master)',
          sourceNote: group.items.map((item) => String(item.verification || '')).filter(Boolean).join(' | ') || null,
          createdById: user.sub,
          items: {
            create: group.items as Prisma.PrescriptionTemplateItemCreateWithoutTemplateInput[],
          },
        },
      });
      result.created += 1;
    }
    return result;
  }

  async importConsumableBundles(user: AuthenticatedUser, file?: Express.Multer.File) {
    if (!file?.buffer) throw new BadRequestException('Drug and consumables Excel file is required.');
    const workbook = XLSX.read(file.buffer, { type: 'buffer', cellDates: false });
    const sheet = workbook.Sheets['Detailed Breakdown'];
    if (!sheet) throw new BadRequestException('The Detailed Breakdown worksheet is required.');
    const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, { header: 1, defval: null });
    const result = { created: 0, unchanged: 0 };
    const grouped = new Map<string, { name: string; strength: string | null; items: Array<Record<string, unknown>> }>();
    for (let index = 4; index < rows.length; index += 1) {
      const row = rows[index];
      if (!row?.[1]) continue;
      const name = String(row[1]).trim();
      const strength = row[2] == null ? null : String(row[2]).trim();
      const consumableName = String(row[3] || '').trim();
      if (!consumableName) continue;
      const typeOrNote = row[4] == null ? null : String(row[4]).trim();
      const quantityPerUse = Math.max(1, Number(row[5]) || 1);
      if (!grouped.has(name)) grouped.set(name, { name, strength, items: [] });
      const alternative = String(typeOrNote || '').toLocaleLowerCase().includes('alternative');
      grouped.get(name)?.items.push({
        sortOrder: grouped.get(name)!.items.length,
        consumableName,
        typeOrNote,
        quantityPerUse,
        alternativeGroup: alternative ? `alternative-${grouped.get(name)!.items.length}` : null,
        required: !alternative,
        sourceRow: index + 1,
      });
    }
    for (const [name, bundle] of grouped) {
      const sourceRowKey = `consumable-bundle:${name}:${bundle.strength || ''}`;
      const existing = await this.prisma.consumableBundle.findFirst({
        where: { clinicId: user.clinicId, sourceRowKey },
        select: { id: true },
      });
      if (existing) {
        result.unchanged += 1;
        continue;
      }
      await this.prisma.consumableBundle.create({
        data: {
          clinicId: user.clinicId,
          sourceRowKey,
          drugOrFluidName: name,
          strength: bundle.strength,
          status: 'DRAFT',
          sourceSheet: 'Detailed Breakdown',
          sourceNote: 'Imported as draft; verify alternatives and clinical approval.',
          createdById: user.sub,
          items: {
            create: bundle.items as Prisma.ConsumableBundleItemCreateWithoutBundleInput[],
          },
        },
      });
      result.created += 1;
    }
    return result;
  }

  async approveTemplate(user: AuthenticatedUser, id: string) {
    const template = await this.prisma.prescriptionTemplate.findFirst({
      where: { id, clinicId: user.clinicId },
      include: { items: true },
    });
    if (!template) throw new NotFoundException('Prescription template not found.');
    if (template.diagnosis === 'UTI') throw new BadRequestException('UTI templates require verification before approval.');
    if (template.items.some((item) =>
      String(item.duration || '').toLocaleLowerCase().includes('as directed')
    )) {
      throw new BadRequestException('Acute Gastritis Templates 5 and 6 require doctor-confirmed durations before approval.');
    }
    return this.prisma.prescriptionTemplate.update({
      where: { id },
      data: { status: 'APPROVED', approvedById: user.sub, approvedAt: new Date() },
    });
  }

  async approveBundle(user: AuthenticatedUser, id: string) {
    const bundle = await this.prisma.consumableBundle.findFirst({
      where: { id, clinicId: user.clinicId },
    });
    if (!bundle) throw new NotFoundException('Consumable bundle not found.');
    return this.prisma.consumableBundle.update({
      where: { id },
      data: { status: 'APPROVED', approvedById: user.sub, approvedAt: new Date() },
    });
  }
}
