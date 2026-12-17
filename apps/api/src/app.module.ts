import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { BillingModule } from './billing/billing.module';
import { HealthController } from './health.controller';
import { MedicinesModule } from './medicines/medicines.module';
import { PatientsModule } from './patients/patients.module';
import { PrismaModule } from './prisma/prisma.module';
import { AdministrationModule } from './administration/administration.module';
import { ConsumablesModule } from './consumables/consumables.module';
import { ConsultationPrescriptionsModule } from './consultations/consultation-prescriptions.module';
import { NursingModule } from './nursing/nursing.module';
import { ProcurementModule } from './procurement/procurement.module';
import { PharmacyOrdersModule } from './pharmacy-orders/pharmacy-orders.module';
import { StaffModule } from './staff/staff.module';
import { FinanceModule } from './finance/finance.module';
import { AuditModule } from './audit/audit.module';
import { LaboratoryModule } from './laboratory/laboratory.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ReportsModule } from './reports/reports.module';
import { ClinicalImportsModule } from './clinical-imports/clinical-imports.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '../../.env' }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
    PrismaModule,
    AuthModule,
    AppointmentsModule,
    PatientsModule,
    MedicinesModule,
    BillingModule,
    AdministrationModule,
    ConsumablesModule,
    ConsultationPrescriptionsModule,
    NursingModule,
    ProcurementModule,
    PharmacyOrdersModule,
    StaffModule,
    FinanceModule,
    AuditModule,
    LaboratoryModule,
    NotificationsModule,
    ReportsModule,
    ClinicalImportsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
