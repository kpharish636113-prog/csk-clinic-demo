import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  getHealth(): { status: 'ok'; database: 'unknown' } {
    return { status: 'ok', database: 'unknown' };
  }

  @Get('ready')
  async getReadiness(): Promise<{ status: 'ok'; database: 'connected'; testDatabase?: true }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return process.env.CSK_E2E_TEST_MODE === 'true'
        ? { status: 'ok', database: 'connected', testDatabase: true }
        : { status: 'ok', database: 'connected' };
    } catch {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        database: 'disconnected',
        message: 'The clinic database is unavailable.',
      });
    }
  }
}

