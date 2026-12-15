import { BadRequestException, ConflictException } from '@nestjs/common';
import { StockOperation } from '../src/medicines/medicine.dto';
import { MedicinesService } from '../src/medicines/medicines.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('MedicinesService stock safety', () => {
  const user = {
    sub: '00000000-0000-4000-8000-000000000001',
    clinicId: '00000000-0000-4000-8000-000000000002',
    role: 'CLINIC_ADMIN' as const,
  };
  const medicineId = '00000000-0000-4000-8000-000000000003';

  it('rejects dispensing an expired medicine', async () => {
    const transaction = {
      medicine: {
        findFirst: jest.fn().mockResolvedValue({
          id: medicineId,
          quantity: 20,
          reorderLevel: 5,
          expiresAt: new Date('2020-01-01T00:00:00.000Z'),
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    } as unknown as PrismaService;

    await expect(new MedicinesService(prisma).adjustStock(user, medicineId, {
      operation: StockOperation.DISPENSE,
      quantity: 1,
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects stale stock writes', async () => {
    const transaction = {
      medicine: {
        findFirst: jest.fn().mockResolvedValue({
          id: medicineId,
          quantity: 20,
          reorderLevel: 5,
          expiresAt: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    } as unknown as PrismaService;

    await expect(new MedicinesService(prisma).adjustStock(user, medicineId, {
      operation: StockOperation.RECEIVE,
      quantity: 5,
    })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('MedicinesService rate-list import', () => {
  const user = {
    sub: '00000000-0000-4000-8000-000000000001',
    clinicId: '00000000-0000-4000-8000-000000000002',
    role: 'CLINIC_ADMIN' as const,
  };

  it('creates new catalog items at zero stock and skips matching existing items', async () => {
    const transaction = {
      medicine: {
        findMany: jest.fn().mockResolvedValue([{ name: 'bandage-10 cm', productSize: "10'S" }]),
        createManyAndReturn: jest.fn().mockResolvedValue([{
          id: '00000000-0000-4000-8000-000000000004',
          name: 'CEFTOPIN 1GM INJ',
          productSize: "1'S",
        }]),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit-id' }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    } as unknown as PrismaService;

    const result = await new MedicinesService(prisma).importRateList(user, [
      { name: 'BANDAGE-10 CM', productSize: "10'S", purchasePrice: 120, sellingPrice: 250 },
      {
        name: 'CEFTOPIN 1GM INJ',
        productSize: "1'S",
        purchasePrice: 23.5,
        sellingPrice: 66.56,
        sourceInvoiceRef: 'A000177 (21/04/2026)',
        sourceRateHistory: [{ rate: 23.5, invoiceRef: 'A000177 (21/04/2026)' }],
      },
    ]);

    expect(result).toEqual({
      created: [{ id: '00000000-0000-4000-8000-000000000004', name: 'CEFTOPIN 1GM INJ', productSize: "1'S" }],
      skipped: [{ name: 'BANDAGE-10 CM', productSize: "10'S", reason: 'Item already exists in this clinic.' }],
      received: 2,
    });
    expect(transaction.medicine.createManyAndReturn).toHaveBeenCalledWith(expect.objectContaining({
      data: [expect.objectContaining({
        quantity: 0,
        purchasePrice: expect.anything(),
        sellingPrice: expect.anything(),
      })],
    }));
    expect(transaction.auditLog.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({
        resourceId: '00000000-0000-4000-8000-000000000004',
        metadata: expect.objectContaining({
          sourceInvoiceRef: 'A000177 (21/04/2026)',
          sourceRateHistory: [{ rate: 23.5, invoiceRef: 'A000177 (21/04/2026)' }],
        }),
      })],
    });
    expect(transaction.auditLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ timeout: 15_000 }),
    );
  });

  it('rejects duplicate items in the same import before opening a transaction', async () => {
    const prisma = {
      $transaction: jest.fn(),
    } as unknown as PrismaService;

    await expect(new MedicinesService(prisma).importRateList(user, [
      { name: 'BANDAGE-10 CM', productSize: "10'S", purchasePrice: 120, sellingPrice: 250 },
      { name: 'bandage-10 cm', productSize: "10's", purchasePrice: 120, sellingPrice: 250 },
    ])).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
