import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { JwtModule } from '@nestjs/jwt';
import { ConsultationPrescriptionsController } from './consultation-prescriptions.controller';
import { ConsultationPrescriptionsService } from './consultation-prescriptions.service';

@Module({
  imports: [AuthModule, JwtModule.register({})],
  controllers: [ConsultationPrescriptionsController],
  providers: [ConsultationPrescriptionsService],
})
export class ConsultationPrescriptionsModule {}
