import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { JwtModule } from '@nestjs/jwt';
import { ClinicalImportsController } from './clinical-imports.controller';
import { ClinicalImportsService } from './clinical-imports.service';

@Module({
  imports: [AuthModule, JwtModule.register({})],
  controllers: [ClinicalImportsController],
  providers: [ClinicalImportsService],
})
export class ClinicalImportsModule {}
