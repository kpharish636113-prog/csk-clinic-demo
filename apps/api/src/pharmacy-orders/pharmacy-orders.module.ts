import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthModule } from '../auth/auth.module';
import { PharmacyOrdersController } from './pharmacy-orders.controller';
import { PharmacyOrdersService } from './pharmacy-orders.service';

@Module({
  imports: [AuthModule, JwtModule.register({})],
  controllers: [PharmacyOrdersController],
  providers: [PharmacyOrdersService],
})
export class PharmacyOrdersModule {}
