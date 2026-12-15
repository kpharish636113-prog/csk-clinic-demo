import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { AuthenticatedUser } from './auth.types';
import { PrismaService } from '../prisma/prisma.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const [scheme, token] = authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('A valid bearer token is required.');
    }

    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET must be configured with at least 32 characters.');
    }

    let claims: AuthenticatedUser;
    try {
      claims = await this.jwt.verifyAsync<AuthenticatedUser>(token, { secret });
    } catch {
      throw new UnauthorizedException('The access token is invalid or expired.');
    }
    const user = await this.prisma.user.findFirst({
      where: { id: claims.sub, clinicId: claims.clinicId, active: true },
      select: {
        id: true,
        clinicId: true,
        role: true,
        roleAssignments: { select: { role: true } },
      },
    });
    if (!user) throw new UnauthorizedException('The clinic account is inactive or no longer exists.');
    const roles = [
      ...new Set([
        user.role,
        ...(user.roleAssignments?.map((assignment) => assignment.role) ?? []),
      ]),
    ];
    request.user = { sub: user.id, clinicId: user.clinicId, role: user.role, roles };

    return true;
  }
}

