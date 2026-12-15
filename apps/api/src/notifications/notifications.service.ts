import { Injectable } from '@nestjs/common';
import { NotificationPriority, NotificationStatus } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser) {
    return this.prisma.notification.findMany({
      where: {
        clinicId: user.clinicId,
        AND: [
          { OR: [{ userId: null }, { userId: user.sub }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        ],
        status: { in: [NotificationStatus.UNREAD, NotificationStatus.READ] },
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
  }

  async unreadCount(user: AuthenticatedUser) {
    return {
      count: await this.prisma.notification.count({
        where: {
          clinicId: user.clinicId,
          AND: [
            { OR: [{ userId: null }, { userId: user.sub }] },
            { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          ],
          status: NotificationStatus.UNREAD,
        },
      }),
    };
  }

  async markRead(user: AuthenticatedUser, id: string) {
    const notification = await this.prisma.notification.findFirst({
      where: { id, clinicId: user.clinicId, OR: [{ userId: null }, { userId: user.sub }] },
      select: { id: true },
    });
    if (!notification) return null;
    return this.prisma.notification.update({
      where: { id },
      data: { status: NotificationStatus.READ, readAt: new Date() },
    });
  }

  async refresh(user: AuthenticatedUser) {
    const lowStock = await this.prisma.medicine.findMany({
      where: { clinicId: user.clinicId, active: true },
      select: { id: true, name: true, quantity: true, reorderLevel: true, expiresAt: true },
      take: 500,
    });

    let created = 0;
    for (const medicine of lowStock) {
      if (medicine.quantity <= medicine.reorderLevel) {
        created += await this.upsert({
          clinicId: user.clinicId,
          type: 'LOW_STOCK',
          title: 'Low medicine stock',
          message: `${medicine.name} has ${medicine.quantity} units remaining.`,
          priority: NotificationPriority.HIGH,
          resourceType: 'medicine',
          resourceId: medicine.id,
          dedupeKey: `low-stock:${medicine.id}`,
        });
      }
      if (medicine.expiresAt) {
        const daysUntilExpiry = Math.ceil(
          (medicine.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000),
        );
        if (daysUntilExpiry >= 0 && daysUntilExpiry <= 30) {
          created += await this.upsert({
            clinicId: user.clinicId,
            type: 'MEDICINE_EXPIRY',
            title: 'Medicine expiry soon',
            message: `${medicine.name} expires in ${daysUntilExpiry} day(s).`,
            priority: NotificationPriority.URGENT,
            resourceType: 'medicine',
            resourceId: medicine.id,
            dedupeKey: `expiry:${medicine.id}:${medicine.expiresAt.toISOString().slice(0, 10)}`,
            expiresAt: medicine.expiresAt,
          });
        }
      }
    }
    return { created };
  }

  private async upsert(input: {
    clinicId: string;
    type: string;
    title: string;
    message: string;
    priority: NotificationPriority;
    resourceType: string;
    resourceId: string;
    dedupeKey: string;
    expiresAt?: Date;
  }) {
    const existing = await this.prisma.notification.findFirst({
      where: { clinicId: input.clinicId, dedupeKey: input.dedupeKey },
      select: { id: true },
    });
    if (existing) return 0;
    await this.prisma.notification.create({ data: input });
    return 1;
  }
}
