import { Module } from '@nestjs/common';
import { PatientsController } from './patients.controller';
import { PatientEncountersService } from './patient-encounters.service';
import { ExternalMedicalRecordsService } from './external-medical-records.service';
import { PatientsService } from './patients.service';
import { PatientVitalsService } from './patient-vitals.service';
import { PatientHistoryController } from './patient-history.controller';
import { PatientHistoryService } from './patient-history.service';
import { AuthModule } from '../auth/auth.module';
import { JwtModule } from '@nestjs/jwt';
import { PatientIntakeService } from './patient-intake.service';
import { PublicPatientIntakeController } from './public-patient-intake.controller';

@Module({
  imports: [AuthModule, JwtModule.register({})],
  controllers: [PatientsController, PatientHistoryController, PublicPatientIntakeController],
  providers: [
    PatientsService,
    PatientEncountersService,
    ExternalMedicalRecordsService,
    PatientHistoryService,
    PatientVitalsService,
    PatientIntakeService,
  ],
})
export class PatientsModule {}
