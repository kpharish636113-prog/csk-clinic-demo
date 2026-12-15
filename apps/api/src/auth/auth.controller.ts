import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { IsEmail, Matches } from 'class-validator';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { AuthenticatedUser } from './auth.types';
import { JwtAuthGuard } from './jwt-auth.guard';
import { Throttle } from '@nestjs/throttler';

class LoginDto {
  @IsString()
  @IsOptional()
  @MinLength(3)
  @MaxLength(120)
  identifier?: string;

  @IsString()
  @IsOptional()
  @MaxLength(120)
  email?: string;

  @IsString()
  @MinLength(12)
  password!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/)
  accessCode?: string;
}

class ChangePasswordDto {
  @IsString()
  @MinLength(12)
  currentPassword!: string;

  @IsString()
  @MinLength(12)
  newPassword!: string;
}

class ClinicSetupDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  clinicName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  clinicRegistrationNumber?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  ownerName!: string;

  @IsEmail()
  @MaxLength(120)
  email!: string;

  @IsString()
  @Matches(/^\+?[1-9]\d{6,14}$/)
  mobile!: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(80)
  username?: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,128}$/)
  password!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  confirmPassword!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  timeZone?: string;
}

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(private readonly authService: AuthService) {}

  @Post('setup/status')
  @HttpCode(HttpStatus.OK)
  async setupStatus() {
    return this.authService.getSetupStatus();
  }

  @Post('setup')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  async setup(
    @Body() body: ClinicSetupDto,
    @Req() request: Request,
  ) {
    return this.authService.initializeClinic(body, request.ip, request.get('user-agent'));
  }

  @Post('login')
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async login(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const identifier = body.identifier?.trim() || body.email?.trim();
    if (!identifier) {
      throw new BadRequestException('Enter your email, mobile number or employee ID.');
    }
    const result = await this.authService.login(identifier, body.password, body.accessCode);
    response.cookie('csk_refresh', result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth',
    });
    const { refreshToken: _refreshToken, ...safeResult } = result;
    void this.authService.auditLogin(
      safeResult.user.id,
      safeResult.user.clinicId,
      request.ip,
      request.get('user-agent'),
    ).catch((error) => {
      this.logger.error('Unable to record the successful login audit event.', error);
    });
    return safeResult;
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const token = request.cookies?.csk_refresh as string | undefined;
    if (!token) {
      throw new UnauthorizedException('The refresh session is missing or expired.');
    }
    const result = await this.authService.refresh(token);
    response.cookie('csk_refresh', result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth',
    });
    const { refreshToken: _refreshToken, ...safeResult } = result;
    return safeResult;
  }

  @Get('session')
  @UseGuards(JwtAuthGuard)
  async session(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getSession(user);
  }

  @Post('logout')
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.authService.logout(request.cookies?.csk_refresh as string | undefined);
    response.clearCookie('csk_refresh', { path: '/api/auth' });
    return { loggedOut: true };
  }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  async changePassword(
    @Body() body: ChangePasswordDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.authService.changePassword(
      user.sub,
      body.currentPassword,
      body.newPassword,
    );
    return { changed: true };
  }
}

