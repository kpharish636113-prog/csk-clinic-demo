import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from './auth.types';
import { ROLES_KEY } from './roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import {
  BUILT_IN_STAFF_ROLES,
  defaultRolePermission,
  isNurseRestrictedPermission,
} from '../staff/staff-permissions';

interface GuardRequest {
  user?: AuthenticatedUser;
  method: string;
  originalUrl?: string;
  url?: string;
}

interface PermissionTarget {
  moduleKey: string;
  actionKey: string;
}

function permissionTarget(request: GuardRequest): PermissionTarget | null {
  const rawPath = (request.originalUrl || request.url || '').split('?')[0];
  const path = rawPath.replace(/^\/api(?=\/|$)/, '') || '/';
  const method = request.method.toUpperCase();
  const actionKey = method === 'GET' || method === 'HEAD'
    ? 'view'
    : method === 'POST'
      ? 'create'
      : method === 'PATCH' || method === 'PUT'
        ? 'edit'
        : method === 'DELETE'
          ? 'delete'
          : '';
  if (!actionKey) return null;

  if (path.startsWith('/clinic/users')) return { moduleKey: 'team_staff', actionKey: 'manage' };
  if (path.startsWith('/audit')) return { moduleKey: 'team_staff', actionKey: 'manage' };
  if (path.startsWith('/clinic/form-options')) {
    return method === 'GET'
      ? { moduleKey: 'patient_management', actionKey: 'view' }
      : { moduleKey: 'settings', actionKey: 'manage' };
  }
  if (path.startsWith('/clinic/settings')) return { moduleKey: 'settings', actionKey };
  if (path.startsWith('/staff/roles')) {
    return { moduleKey: 'team_staff', actionKey: method === 'GET' ? 'view' : 'manage' };
  }
  if (path.startsWith('/staff/me')) return { moduleKey: 'staff_self_service', actionKey: 'view' };
  if (path.startsWith('/staff/members')) {
    return {
      moduleKey: 'team_staff',
      actionKey: path.endsWith('/login-access') || method === 'DELETE' ? 'manage' : actionKey,
    };
  }
  if (path.startsWith('/staff/attendance')) {
    if (method === 'PATCH') return { moduleKey: 'team_staff', actionKey: 'edit' };
    if (/\/(check-in|check-out)$/.test(path)) {
      return { moduleKey: 'staff_self_service', actionKey: 'manage' };
    }
    return { moduleKey: 'staff_self_service', actionKey: 'view' };
  }
  if (path.startsWith('/staff/leave')) {
    if (path.endsWith('/review')) return { moduleKey: 'team_staff', actionKey: 'manage' };
    if (path.endsWith('/cancel')) return { moduleKey: 'staff_self_service', actionKey: 'edit' };
    if (path.endsWith('/document')) return { moduleKey: 'staff_self_service', actionKey: 'view' };
    return { moduleKey: 'staff_self_service', actionKey };
  }
  if (path.startsWith('/staff/activity')) return { moduleKey: 'team_staff', actionKey: 'view' };
  if (path.startsWith('/patients')) {
    if (/\/(drafts|intake)(\/|$)/.test(path) || (path === '/patients' && method === 'POST')) {
      return { moduleKey: 'patient_registration', actionKey };
    }
    if (/^\/patients\/[^/]+$/.test(path) && method === 'PATCH') {
      return { moduleKey: 'patient_registration', actionKey };
    }
    if (/\/vitals(\/|$)/.test(path)) return { moduleKey: 'vitals', actionKey };
    if (/\/prescriptions(\/|$)/.test(path)) return { moduleKey: 'prescription', actionKey };
    if (/\/encounters(\/|$)/.test(path)) return { moduleKey: 'doctor_workspace', actionKey };
    return { moduleKey: 'patient_management', actionKey };
  }
  if (path.startsWith('/appointments')) {
    return {
      moduleKey: /\/queue(\/|$)/.test(path) ? 'queue_management' : 'front_desk',
      actionKey: /\/queue\/[^/]+\/status$/.test(path) ? 'manage' : actionKey,
    };
  }
  if (path.startsWith('/nursing')) return { moduleKey: 'nurse_workspace', actionKey };
  if (path.startsWith('/consultation-prescriptions')) return { moduleKey: 'prescription', actionKey };
  if (path.startsWith('/prescription-medications')) return { moduleKey: 'medication_dispensing', actionKey };
  if (path.startsWith('/medicines')) return { moduleKey: 'medicine_stock', actionKey };
  if (path.startsWith('/billing')) return { moduleKey: 'billing', actionKey };
  if (path.startsWith('/laboratory')) return { moduleKey: 'laboratory', actionKey };
  if (path.startsWith('/notifications')) return { moduleKey: 'dashboard', actionKey };
  if (path.startsWith('/reports')) return { moduleKey: 'reports', actionKey };
  if (path.startsWith('/finance')) return { moduleKey: 'finance', actionKey };
  if (path.startsWith('/consumables') || path.startsWith('/procurement')) {
    return { moduleKey: 'medicine_stock', actionKey };
  }
  if (path.startsWith('/pharmacy/orders') || path.startsWith('/pharmacy-orders')) {
    return { moduleKey: 'pharmacy', actionKey };
  }
  return null;
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<GuardRequest>();
    const user = request.user;
    if (!user) throw new ForbiddenException('You do not have permission to perform this action.');

    const rawPath = (request.originalUrl || request.url || '').split('?')[0];
    const path = rawPath.replace(/^\/api(?=\/|$)/, '') || '/';
    const method = request.method.toUpperCase();
    const target = permissionTarget(request);
    const currentUser = await this.prisma.user.findFirst({
      where: { id: user.sub, clinicId: user.clinicId, active: true },
      select: {
        role: true,
        staffRoleId: true,
        roleAssignments: { select: { role: true } },
      },
    });
    if (!currentUser) throw new ForbiddenException('Your account is no longer active.');
    const effectiveRoles = [
      ...new Set([
        currentUser.role,
        ...(currentUser.roleAssignments?.map((assignment) => assignment.role) ?? []),
      ]),
    ];
    const handlerRoles = this.reflector.get?.<UserRole[]>(ROLES_KEY, context.getHandler());
    if (handlerRoles?.length && !handlerRoles.some((role) => effectiveRoles.includes(role))) {
      throw new ForbiddenException('You do not have permission to perform this action.');
    }
    if (
      !handlerRoles?.length
      && currentUser.role !== UserRole.CUSTOM
      && roles?.length
      && !roles.some((role) => effectiveRoles.includes(role))
    ) {
      throw new ForbiddenException('You do not have permission to perform this action.');
    }

    const hasAdministratorRole = effectiveRoles.some((role) =>
      role === UserRole.SUPER_ADMIN
      || role === UserRole.CLINIC_OWNER
      || role === UserRole.CLINIC_ADMIN
    );
    if (hasAdministratorRole) {
      return true;
    }

    if (target) {
      const hasNurseRole = effectiveRoles.some((role) =>
        role === UserRole.NURSE || role === UserRole.RECEPTIONIST
      );
      if (hasNurseRole && isNurseRestrictedPermission(target.moduleKey, target.actionKey)) {
        throw new ForbiddenException('This action is not available to the Front Office + Nurse role.');
      }
      const override = await this.prisma.staffUserPermissionOverride?.findUnique({
        where: {
          clinicId_userId_moduleKey_actionKey: {
            clinicId: user.clinicId,
            userId: user.sub,
            moduleKey: target.moduleKey,
            actionKey: target.actionKey,
          },
        },
        select: { allowed: true },
      });
      if (override) {
        if (override.allowed) return true;
        throw new ForbiddenException('An individual permission override denies this action.');
      }
      const roleRecord = currentUser.staffRoleId
        ? await this.prisma.staffRole.findFirst({
            where: { id: currentUser.staffRoleId, clinicId: user.clinicId },
            select: { id: true, systemRole: true },
          })
        : await this.prisma.staffRole.findFirst({
            where: {
              clinicId: user.clinicId,
              systemRole: currentUser.role === UserRole.RECEPTIONIST ? UserRole.NURSE : currentUser.role,
            },
            select: { id: true, systemRole: true },
          });
      if (roleRecord) {
        const [configuredCount, grant] = await Promise.all([
          this.prisma.staffRolePermission.count({
            where: { clinicId: user.clinicId, roleId: roleRecord.id },
          }),
          this.prisma.staffRolePermission.findFirst({
            where: {
              clinicId: user.clinicId,
              roleId: roleRecord.id,
              moduleKey: target.moduleKey,
              actionKey: target.actionKey,
            },
            select: { enabled: true },
          }),
        ]);
        if (configuredCount > 0) {
          if (grant?.enabled) return true;
          if (target.actionKey !== 'manage') {
            const manageGrant = await this.prisma.staffRolePermission.findFirst({
              where: {
                clinicId: user.clinicId,
                roleId: roleRecord.id,
                moduleKey: target.moduleKey,
                actionKey: 'manage',
                enabled: true,
              },
              select: { id: true },
            });
            if (manageGrant) return true;
          }
          throw new ForbiddenException('Your role does not have permission to perform this action.');
        }
      }
      const defaultRoleKey = roleRecord?.systemRole
        ?? (currentUser.role === UserRole.RECEPTIONIST ? UserRole.NURSE : currentUser.role);
      if (BUILT_IN_STAFF_ROLES.some((role) => role.key === defaultRoleKey)) {
        if (
          defaultRolePermission(defaultRoleKey, target.moduleKey, target.actionKey)
          || (
            target.actionKey !== 'manage'
            && defaultRolePermission(defaultRoleKey, target.moduleKey, 'manage')
          )
        ) {
          return true;
        }
        throw new ForbiddenException('Your role does not have permission to perform this action.');
      }
      const isOwnPermissionRead = path === '/staff/permissions/me' && method === 'GET';
      if (currentUser.role === UserRole.CUSTOM && !isOwnPermissionRead) {
        throw new ForbiddenException('Your custom role does not have permission to perform this action.');
      }
    } else {
      if (currentUser.role === UserRole.CUSTOM && !(path === '/staff/permissions/me' && method === 'GET')) {
        throw new ForbiddenException('Your custom role does not have permission to perform this action.');
      }
    }
    return true;
  }
}

