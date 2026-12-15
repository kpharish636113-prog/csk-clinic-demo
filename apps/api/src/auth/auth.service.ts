import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcryptjs';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from './auth.types';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  private async hasAdministrativeOwner(): Promise<boolean> {
    return Boolean(await this.prisma.user.findFirst({
      where: {
        role: { in: [UserRole.SUPER_ADMIN, UserRole.CLINIC_OWNER, UserRole.CLINIC_ADMIN] },
      },
      select: { id: true },
    }));
  }

  async getSetupStatus(): Promise<{ setupRequired: boolean }> {
    return { setupRequired: !(await this.hasAdministrativeOwner()) };
  }

  async initializeClinic(
    input: {
      clinicName: string;
      clinicRegistrationNumber?: string;
      ownerName: string;
      email: string;
      mobile: string;
      username?: string;
      password: string;
      confirmPassword: string;
      address?: string;
      timeZone?: string;
    },
    ipAddress?: string,
    userAgent?: string,
  ) {
    if (input.password !== input.confirmPassword) {
      throw new BadRequestException('Password confirmation does not match.');
    }
    if (await this.hasAdministrativeOwner()) {
      throw new ConflictException('Clinic setup has already been completed.');
    }

    const email = input.email.trim().toLowerCase();
    const mobile = input.mobile.trim().replace(/[\s().-]/g, '');
    const username = input.username?.trim() || undefined;

    const existingEmail = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existingEmail) throw new ConflictException('This email is already in use.');
    if (username) {
      const existingUsername = await this.prisma.user.findUnique({ where: { username }, select: { id: true } });
      if (existingUsername) throw new ConflictException('This username is already in use.');
    }
    if (await this.prisma.user.findUnique({ where: { mobile }, select: { id: true } })) {
      throw new ConflictException('This mobile number is already in use.');
    }

    const passwordHash = await hash(input.password, 12);
    const clinics = await this.prisma.clinic.findMany({
      orderBy: { createdAt: 'asc' },
      take: 1,
      select: { id: true },
    });
    const clinic = clinics[0]
      ? await this.prisma.clinic.update({
          where: { id: clinics[0].id },
          data: {
            name: input.clinicName.trim(),
            registrationNumber: input.clinicRegistrationNumber?.trim() || null,
            phone: mobile,
            email,
            address: input.address?.trim() || null,
            timezone: input.timeZone?.trim() || 'Asia/Kolkata',
          },
        })
      : await this.prisma.clinic.create({
          data: {
            name: input.clinicName.trim(),
            registrationNumber: input.clinicRegistrationNumber?.trim() || null,
            phone: mobile,
            email,
            address: input.address?.trim() || null,
            timezone: input.timeZone?.trim() || 'Asia/Kolkata',
          },
        });

    if (await this.hasAdministrativeOwner()) {
      throw new ConflictException('Clinic setup has already been completed.');
    }

    const owner = await this.prisma.user.create({
      data: {
        clinicId: clinic.id,
        email,
        mobile,
        username,
        passwordHash,
        role: UserRole.CLINIC_OWNER,
      },
      select: { id: true, clinicId: true, email: true, role: true },
    });
    await this.prisma.userRoleAssignment.create({
      data: { clinicId: clinic.id, userId: owner.id, role: UserRole.CLINIC_OWNER },
    });
    await this.prisma.auditLog.create({
      data: {
        userId: owner.id,
        clinicId: clinic.id,
        action: 'CLINIC_INITIAL_SETUP',
        resource: 'clinic',
        resourceId: clinic.id,
        ipAddress,
        userAgent,
      },
    });

    return {
      setupComplete: true,
      clinic: { id: clinic.id, name: clinic.name },
      owner: { id: owner.id, email: owner.email, role: owner.role },
    };
  }

  private hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private effectiveRoles(role: { role: string; roleAssignments?: Array<{ role: string }> }): string[] {
    return [...new Set([role.role, ...(role.roleAssignments?.map((assignment) => assignment.role) ?? [])])];
  }

  private async createRefreshSession(userId: string) {
    const refreshToken = randomBytes(48).toString('base64url');
    await this.prisma.refreshSession.create({
      data: {
        userId,
        tokenHash: this.hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    return refreshToken;
  }

  async auditLogin(userId: string, clinicId: string, ipAddress?: string, userAgent?: string) {
    await this.prisma.auditLog.create({
      data: {
        userId,
        clinicId,
        action: 'AUTH_LOGIN',
        resource: 'auth',
        ipAddress,
        userAgent,
      },
    });
  }

  async login(identifier: string, password: string, accessCode?: string) {
    const normalizedIdentifier = identifier.trim();
    const normalizedEmail = normalizedIdentifier.toLowerCase();
    const normalizedMobile = normalizedIdentifier.replace(/[\s().-]/g, '');

    let user = await this.prisma.user.findFirst({
      where: {
        active: true,
        OR: [
          { email: normalizedEmail },
          { username: normalizedIdentifier },
          { mobile: normalizedMobile },
        ],
      },
      select: {
        id: true,
        clinicId: true,
        email: true,
        passwordHash: true,
        role: true,
        roleAssignments: { select: { role: true } },
      },
    });

    if (!user) {
      const staffProfile = await this.prisma.staffProfile.findFirst({
        where: {
          OR: [
            { employeeId: { equals: normalizedIdentifier, mode: 'insensitive' } },
            { phone: normalizedMobile },
            { email: { equals: normalizedEmail, mode: 'insensitive' } },
          ],
          status: 'ACTIVE',
          loginUser: { active: true },
        },
        select: {
          loginUser: {
            select: {
              id: true,
              clinicId: true,
              email: true,
              passwordHash: true,
              role: true,
              roleAssignments: { select: { role: true } },
            },
          },
        },
      });
      user = staffProfile?.loginUser ?? null;
    }

    if (!user || !(await compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const roles = this.effectiveRoles(user);
    const accessCodeRoles = new Set<string>([
      UserRole.SUPER_ADMIN,
      UserRole.CLINIC_OWNER,
      UserRole.CLINIC_ADMIN,
      UserRole.DOCTOR,
    ]);
    if (roles.some((role) => accessCodeRoles.has(role))) {
      const expectedCode = this.config.get<string>('ADMIN_DOCTOR_ACCESS_CODE');
      if (!expectedCode || !/^\d{6}$/.test(expectedCode)) {
        this.logger.error('ADMIN_DOCTOR_ACCESS_CODE must be configured as a six-digit secret.');
        throw new ServiceUnavailableException('Admin + Doctor security code is not configured.');
      }
      const expectedBuffer = Buffer.from(expectedCode);
      const providedBuffer = Buffer.from(accessCode || '');
      if (
        providedBuffer.length !== expectedBuffer.length
        || !timingSafeEqual(providedBuffer, expectedBuffer)
      ) {
        throw new UnauthorizedException('Invalid email, password, or security code.');
      }
    }

    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET must be configured with at least 32 characters.');
    }

    const accessToken = await this.jwt.signAsync(
      { sub: user.id, clinicId: user.clinicId, role: user.role, roles },
      {
        secret,
        expiresIn: 900,
      },
    );

    const refreshToken = await this.createRefreshSession(user.id);
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: 900,
      refreshToken,
      user: { id: user.id, email: user.email, role: user.role, roles, clinicId: user.clinicId },
    };
  }

  async refresh(refreshToken: string) {
    const session = await this.prisma.refreshSession.findUnique({
      where: { tokenHash: this.hashRefreshToken(refreshToken) },
      include: {
        user: {
          select: {
            id: true,
            clinicId: true,
            email: true,
            role: true,
            active: true,
            roleAssignments: { select: { role: true } },
          },
        },
      },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.active) {
      throw new UnauthorizedException('The refresh session is invalid or expired.');
    }

    const rotation = await this.prisma.refreshSession.updateMany({
      where: { id: session.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
    if (rotation.count !== 1) {
      throw new UnauthorizedException('The refresh session is invalid or expired.');
    }
    const newRefreshToken = await this.createRefreshSession(session.user.id);
    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET must be configured with at least 32 characters.');
    }
    const roles = this.effectiveRoles(session.user);
    const accessToken = await this.jwt.signAsync(
      { sub: session.user.id, clinicId: session.user.clinicId, role: session.user.role, roles },
      { secret, expiresIn: 900 },
    );
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: 900,
      refreshToken: newRefreshToken,
      user: {
        id: session.user.id,
        email: session.user.email,
        role: session.user.role,
        roles,
        clinicId: session.user.clinicId,
      },
    };
  }

  async getSession(user: AuthenticatedUser) {
    const account = await this.prisma.user.findFirst({
      where: { id: user.sub, clinicId: user.clinicId, active: true },
      select: {
        id: true,
        clinicId: true,
        email: true,
        role: true,
        roleAssignments: { select: { role: true } },
      },
    });
    if (!account) {
      throw new UnauthorizedException('The clinic session is no longer valid.');
    }
    const roles = this.effectiveRoles(account);
    return {
      authenticated: true,
      user: {
        id: account.id,
        email: account.email,
        role: account.role,
        roles,
        clinicId: account.clinicId,
      },
    };
  }

  async logout(refreshToken?: string): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.refreshSession.updateMany({
      where: { tokenHash: this.hashRefreshToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    if (currentPassword === newPassword) {
      throw new UnauthorizedException('The new password must be different from the current password.');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, clinicId: true, passwordHash: true },
    });
    if (!user || !(await compare(currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('The current password is incorrect.');
    }
    const passwordHash = await hash(newPassword, 12);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash },
      }),
      this.prisma.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.auditLog.create({
        data: {
          userId,
          clinicId: user.clinicId,
          action: 'AUTH_PASSWORD_CHANGED',
          resource: 'user',
          resourceId: userId,
        },
      }),
    ]);
  }
}
