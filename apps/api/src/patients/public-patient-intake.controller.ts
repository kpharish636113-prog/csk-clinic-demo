import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { SubmitPatientIntakeDto } from './patient-intake.dto';
import { PatientIntakeService } from './patient-intake.service';

@Controller('public-intake')
export class PublicPatientIntakeController {
  constructor(private readonly intake: PatientIntakeService) {}

  @Get(':clinicId')
  getClinic(@Param('clinicId', new ParseUUIDPipe()) clinicId: string) {
    return this.intake.getPublicClinic(clinicId);
  }

  @Post(':clinicId')
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  submit(
    @Param('clinicId', new ParseUUIDPipe()) clinicId: string,
    @Body() body: SubmitPatientIntakeDto,
  ) {
    return this.intake.submit(clinicId, body);
  }
}
