import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StaffController, StaffInvitationsController } from './staff.controller';
import { StaffInvitationEmailService } from './staff-invitation-email.service';
import { StaffService } from './staff.service';

@Module({
  imports: [AuthModule],
  controllers: [StaffController, StaffInvitationsController],
  providers: [StaffInvitationEmailService, StaffService],
  exports: [StaffService],
})
export class StaffModule {}
