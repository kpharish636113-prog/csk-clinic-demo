import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MedicineStockMovementType, Prisma, PurchaseOrderStatus, UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreatePurchaseOrderDto,
  CreateSupplierDto,
  ReceivePurchaseOrderDto,
  UpdateSupplierDto,
} from './procurement.dto';

const ORDER_INCLUDE = {
  supplier: true,
  items: {
    include: { medicine: { select: { id: true, name: true, batchNumber: true, quantity: true, purchasePrice: true } } },
    orderBy: { createdAt: 'asc' },
  },
  receipts: {
    include: { items: true, receivedBy: { select: { id: true, email: true } } },
    orderBy: { receivedAt: 'desc' },
  },
} satisfies Prisma.PurchaseOrderInclude;

@Injectable()
export class ProcurementService {
  constructor(private readonly prisma: PrismaService) {}

  listSuppliers(clinicId: string) {
    return this.prisma.supplier.findMany({
      where: { clinicId },
      include: { _count: { select: { purchaseOrders: true } } },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
  }

  async createSupplier(user: AuthenticatedUser, input: CreateSupplierDto) {
    const name = input.name.trim();
    if (!name) throw new BadRequestException('Supplier name cannot be empty.');
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const supplier = await transaction.supplier.create({
          data: {
            clinicId: user.clinicId,
            name,
            contactName: input.contactName?.trim() || null,
            phone: input.phone?.trim() || null,
            email: input.email?.trim() || null,
            address: input.address?.trim() || null,
            taxId: input.taxId?.trim() || null,
          },
        });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'SUPPLIER_CREATED',
          resource: 'supplier',
          resourceId: supplier.id,
        });
        return supplier;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A supplier with this name already exists.');
      }
      throw error;
    }
  }

  async updateSupplier(user: AuthenticatedUser, id: string, input: UpdateSupplierDto) {
    const existing = await this.prisma.supplier.findFirst({
      where: { id, clinicId: user.clinicId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Supplier not found.');
    if (input.name !== undefined && !input.name.trim()) {
      throw new BadRequestException('Supplier name cannot be empty.');
    }
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.supplier.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.contactName !== undefined ? { contactName: input.contactName.trim() || null } : {}),
            ...(input.phone !== undefined ? { phone: input.phone.trim() || null } : {}),
            ...(input.email !== undefined ? { email: input.email.trim() || null } : {}),
            ...(input.address !== undefined ? { address: input.address.trim() || null } : {}),
            ...(input.taxId !== undefined ? { taxId: input.taxId.trim() || null } : {}),
            ...(input.active !== undefined ? { active: input.active } : {}),
          },
        });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'SUPPLIER_UPDATED',
          resource: 'supplier',
          resourceId: id,
          metadata: { fields: Object.keys(input) },
        });
        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A supplier with this name already exists.');
      }
      throw error;
    }
  }

  listOrders(clinicId: string) {
    return this.prisma.purchaseOrder.findMany({
      where: { clinicId },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  async createOrder(user: AuthenticatedUser, input: CreatePurchaseOrderDto) {
    const medicineIds = input.items.map((item) => item.medicineId);
    if (new Set(medicineIds).size !== medicineIds.length) {
      throw new BadRequestException('A medicine can only appear once on a purchase order.');
    }
    const total = input.items.reduce(
      (sum, item) => sum.plus(new Prisma.Decimal(item.unitCost).mul(item.quantity)),
      new Prisma.Decimal(0),
    );
    if (!total.isFinite() || total.greaterThan('9999999999.99')) {
      throw new BadRequestException('Purchase order total exceeds the supported amount.');
    }

    return this.prisma.$transaction(async (transaction) => {
      const [supplier, medicines] = await Promise.all([
        transaction.supplier.findFirst({
          where: { id: input.supplierId, clinicId: user.clinicId, active: true },
          select: { id: true },
        }),
        transaction.medicine.findMany({
          where: { id: { in: medicineIds }, clinicId: user.clinicId, active: true },
          select: { id: true },
        }),
      ]);
      if (!supplier) throw new NotFoundException('Active supplier not found in this clinic.');
      if (medicines.length !== medicineIds.length) {
        throw new NotFoundException('One or more active medicines were not found in this clinic.');
      }

      const clinic = await transaction.clinic.update({
        where: { id: user.clinicId },
        data: { nextPurchaseOrderNumber: { increment: 1 } },
        select: { nextPurchaseOrderNumber: true },
      });
      const orderNumber = `PO-${String(clinic.nextPurchaseOrderNumber - 1).padStart(6, '0')}`;
      const order = await transaction.purchaseOrder.create({
        data: {
          clinicId: user.clinicId,
          supplierId: supplier.id,
          createdById: user.sub,
          orderNumber,
          expectedAt: input.expectedAt ? new Date(`${input.expectedAt.slice(0, 10)}T00:00:00.000Z`) : null,
          notes: input.notes?.trim() || null,
          subtotal: total,
          items: {
            create: input.items.map((item) => ({
              clinicId: user.clinicId,
              medicineId: item.medicineId,
              orderedQuantity: item.quantity,
              unitCost: new Prisma.Decimal(item.unitCost),
              lineTotal: new Prisma.Decimal(item.unitCost).mul(item.quantity),
            })),
          },
        },
        include: ORDER_INCLUDE,
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PURCHASE_ORDER_CREATED',
        resource: 'purchase_order',
        resourceId: order.id,
        metadata: { orderNumber, supplierId: supplier.id, itemCount: input.items.length },
      });
      return order;
    });
  }

  async receiveOrder(user: AuthenticatedUser, id: string, input: ReceivePurchaseOrderDto) {
    const existingReceipt = await this.prisma.purchaseReceipt.findFirst({
      where: { clinicId: user.clinicId, idempotencyKey: input.idempotencyKey },
      select: { purchaseOrderId: true },
    });
    if (existingReceipt) {
      if (existingReceipt.purchaseOrderId !== id) {
        throw new ConflictException('This receipt key was already used for a different purchase order.');
      }
      return this.getOrder(user.clinicId, id);
    }

    try {
      await this.prisma.$transaction(async (transaction) => {
      const purchaseOrder = await transaction.purchaseOrder.findFirst({
        where: { id, clinicId: user.clinicId },
        include: { items: { include: { medicine: true } } },
      });
      if (!purchaseOrder) throw new NotFoundException('Purchase order not found.');
      if (
        purchaseOrder.status !== PurchaseOrderStatus.ORDERED &&
        purchaseOrder.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED
      ) {
        throw new ConflictException('This purchase order cannot receive more stock.');
      }
      const requestedIds = input.items.map((item) => item.purchaseOrderItemId);
      if (new Set(requestedIds).size !== requestedIds.length) {
        throw new BadRequestException('A purchase order line can only appear once per receipt.');
      }
      const orderItems = new Map(purchaseOrder.items.map((item) => [item.id, item]));
      for (const received of input.items) {
        const item = orderItems.get(received.purchaseOrderItemId);
        if (!item) throw new NotFoundException('Purchase order line not found.');
        if (item.receivedQuantity + received.quantity > item.orderedQuantity) {
          throw new BadRequestException(`Receipt quantity exceeds the remaining order for ${item.medicine.name}.`);
        }
        if (!item.medicine.active) {
          throw new ConflictException(`${item.medicine.name} is archived and cannot receive new stock.`);
        }
        if (item.medicine.quantity + received.quantity > 2147483647) {
          throw new BadRequestException(`Stock quantity is too large for ${item.medicine.name}.`);
        }
      }

      const receipt = await transaction.purchaseReceipt.create({
        data: {
          clinicId: user.clinicId,
          purchaseOrderId: purchaseOrder.id,
          receivedById: user.sub,
          idempotencyKey: input.idempotencyKey,
          supplierDocumentNumber: input.supplierDocumentNumber?.trim() || null,
          notes: input.notes?.trim() || null,
        },
      });
      for (const received of input.items) {
        const item = orderItems.get(received.purchaseOrderItemId)!;
        const quantityAfter = item.medicine.quantity + received.quantity;
        const updatedMedicine = await transaction.medicine.updateMany({
          where: { id: item.medicineId, clinicId: user.clinicId, quantity: item.medicine.quantity, active: true },
          data: { quantity: quantityAfter, purchasePrice: item.unitCost },
        });
        if (updatedMedicine.count !== 1) {
          throw new ConflictException('Medicine stock changed during receipt. Refresh and retry.');
        }
        const movement = await transaction.medicineStockMovement.create({
          data: {
            clinicId: user.clinicId,
            medicineId: item.medicineId,
            userId: user.sub,
            type: MedicineStockMovementType.RECEIVED,
            quantityDelta: received.quantity,
            quantityBefore: item.medicine.quantity,
            quantityAfter,
            reason: `Purchase order ${purchaseOrder.orderNumber} receipt`,
          },
        });
        const receiptItem = await transaction.purchaseReceiptItem.create({
          data: {
            clinicId: user.clinicId,
            purchaseReceiptId: receipt.id,
            purchaseOrderItemId: item.id,
            quantity: received.quantity,
            unitCost: item.unitCost,
          },
          select: { id: true },
        });
        const updatedItem = await transaction.purchaseOrderItem.updateMany({
          where: { id: item.id, clinicId: user.clinicId, receivedQuantity: item.receivedQuantity },
          data: { receivedQuantity: { increment: received.quantity } },
        });
        if (updatedItem.count !== 1) {
          throw new ConflictException('Purchase order quantities changed during receipt. Refresh and retry.');
        }
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'PURCHASE_STOCK_RECEIVED',
          resource: 'medicine',
          resourceId: item.medicineId,
          metadata: {
            orderNumber: purchaseOrder.orderNumber,
            receiptId: receipt.id,
            receiptItemId: receiptItem.id,
            quantity: received.quantity,
            quantityBefore: item.medicine.quantity,
            quantityAfter,
          },
        });
      }

      const requested = new Map(input.items.map((item) => [item.purchaseOrderItemId, item.quantity]));
      const complete = purchaseOrder.items.every((item) => (
        item.receivedQuantity + (requested.get(item.id) || 0) >= item.orderedQuantity
      ));
      await transaction.purchaseOrder.update({
        where: { id },
        data: { status: complete ? PurchaseOrderStatus.RECEIVED : PurchaseOrderStatus.PARTIALLY_RECEIVED },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PURCHASE_RECEIPT_CREATED',
        resource: 'purchase_receipt',
        resourceId: receipt.id,
        metadata: { orderNumber: purchaseOrder.orderNumber, lineCount: input.items.length },
      });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.prisma.purchaseReceipt.findFirst({
          where: { clinicId: user.clinicId, idempotencyKey: input.idempotencyKey },
          select: { purchaseOrderId: true },
        });
        if (existing?.purchaseOrderId === id) return this.getOrder(user.clinicId, id);
      }
      throw error;
    }
    return this.getOrder(user.clinicId, id);
  }

  async cancelOrder(user: AuthenticatedUser, id: string) {
    return this.prisma.$transaction(async (transaction) => {
      const order = await transaction.purchaseOrder.findFirst({
        where: { id, clinicId: user.clinicId },
        include: { items: { select: { receivedQuantity: true } } },
      });
      if (!order) throw new NotFoundException('Purchase order not found.');
      if (order.status === PurchaseOrderStatus.CANCELLED) return order;
      if (order.status !== PurchaseOrderStatus.ORDERED || order.items.some((item) => item.receivedQuantity > 0)) {
        throw new ConflictException('Only an unreceived purchase order can be cancelled.');
      }
      const updated = await transaction.purchaseOrder.update({
        where: { id },
        data: { status: PurchaseOrderStatus.CANCELLED },
        include: ORDER_INCLUDE,
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'PURCHASE_ORDER_CANCELLED',
        resource: 'purchase_order',
        resourceId: id,
        metadata: { orderNumber: order.orderNumber },
      });
      return updated;
    });
  }

  private async getOrder(clinicId: string, id: string) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id, clinicId },
      include: ORDER_INCLUDE,
    });
    if (!order) throw new NotFoundException('Purchase order not found.');
    return order;
  }
}
