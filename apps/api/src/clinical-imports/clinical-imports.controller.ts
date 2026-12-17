import {
  Body,
  Controller,
  Get,
  Patch,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ClinicalImportsService } from './clinical-imports.service';

const TEMPLATE_ADMINS = [UserRole.SUPER_ADMIN, UserRole.CLINIC_OWNER, UserRole.CLINIC_ADMIN, UserRole.DOCTOR];

@Controller('clinical-imports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ClinicalImportsController {
  constructor(private readonly imports: ClinicalImportsService) {}

  @Get('diagnoses')
  @Roles(...TEMPLATE_ADMINS)
  listDiagnoses(@CurrentUser() user: AuthenticatedUser) {
    return this.imports.listDiagnoses(user);
  }

  @Post('diagnoses')
  @Roles(...TEMPLATE_ADMINS)
  createDiagnosis(@CurrentUser() user: AuthenticatedUser, @Body() body: { name: string; icdCode?: string; aliases?: string[] }) {
    return this.imports.createDiagnosis(user, body);
  }

  @Post('diagnoses/import')
  @Roles(...TEMPLATE_ADMINS)
  @UseInterceptors(FileInterceptor('file'))
  importDiagnoses(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.imports.importDiagnoses(user, file);
  }

  @Get('templates')
  @Roles(...TEMPLATE_ADMINS)
  listTemplates(@CurrentUser() user: AuthenticatedUser) {
    return this.imports.listTemplates(user);
  }

  @Get('bundles')
  @Roles(...TEMPLATE_ADMINS)
  listBundles(@CurrentUser() user: AuthenticatedUser) {
    return this.imports.listBundles(user);
  }

  @Post('prescription-templates')
  @Roles(...TEMPLATE_ADMINS)
  @UseInterceptors(FileInterceptor('file'))
  importTemplates(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.imports.importPrescriptionTemplates(user, file);
  }

  @Post('consumable-bundles')
  @Roles(...TEMPLATE_ADMINS)
  @UseInterceptors(FileInterceptor('file'))
  importBundles(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.imports.importConsumableBundles(user, file);
  }

  @Patch('templates/:id/approve')
  @Roles(...TEMPLATE_ADMINS)
  approveTemplate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.imports.approveTemplate(user, id);
  }

  @Patch('bundles/:id/approve')
  @Roles(...TEMPLATE_ADMINS)
  approveBundle(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.imports.approveBundle(user, id);
  }
}
