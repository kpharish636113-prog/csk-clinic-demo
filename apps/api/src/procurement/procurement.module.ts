import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthModule } from '../auth/auth.module';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';

@Module({
  imports: [AuthModule, JwtModule.register({})],
  controllers: [ProcurementController],
  providers: [ProcurementService],
})
export class ProcurementModule {}
