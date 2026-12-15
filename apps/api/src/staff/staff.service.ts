import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  Gender,
  Prisma,
  StaffAttendanceStatus,
  StaffEmploymentType,
  StaffLeaveStatus,
  StaffLeaveType,
  StaffStatus,
  UserRole,
} from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { hash } from 'bcryptjs';
import { AuthenticatedUser } from '../auth/auth.types';
import { writeAuditLog } from '../audit/audit-log.utils';
import { PrismaService } from '../prisma/prisma.service';
import {
  StaffInvitationEmailService,
  type StaffInvitationEmailResult,
  type StaffInvitationEmailSender,
} from './staff-invitation-email.service';
import { validateStaffDataUrl } from './staff-file.utils';
import {
  AcceptStaffInvitationDto,
  BulkStaffAttendanceDto,
  CreateStaffDto,
  CreateStaffLeaveDto,
  CreateStaffRoleDto,
  ReviewStaffLeaveDto,
  StaffAttendanceCorrectionDto,
  StaffDateQueryDto,
  StaffListQueryDto,
  UpdateStaffDto,
  UpdateStaffRoleDto,
} from './staff.dto';
import {
  BUILT_IN_STAFF_ROLES,
  defaultRolePermission,
  isNurseRestrictedPermission,
  isStaffAction,
  isStaffModuleKey,
  STAFF_ACTIONS,
  STAFF_MODULES,
} from './staff-permissions';

const MANAGER_ROLES: UserRole[] = [UserRole.SUPER_ADMIN, UserRole.CLINIC_OWNER, UserRole.CLINIC_ADMIN];
const MEMBER_ROLES: UserRole[] = [
  ...MANAGER_ROLES,
  UserRole.RECEPTIONIST,
  UserRole.DOCTOR,
  UserRole.NURSE,
  UserRole.PHARMACIST,
  UserRole.LABORATORY_TECHNICIAN,
  UserRole.ACCOUNTANT,
  UserRole.CUSTOM,
];
const ACTIVE_LEAVE_STATUSES = [StaffLeaveStatus.PENDING, StaffLeaveStatus.APPROVED];

function dateOnly(value: string, field: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date.`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date.`);
  }
  return parsed;
}

function clinicLocalTimeToUtc(date: Date, time: string, timeZone: string): Date {
  const [hour, minute] = time.split(':').map(Number);
  const targetUtc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour, minute);
  let timestamp = targetUtc;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map(({ type, value }) => [type, value]));
    const displayedAsUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
    const correction = targetUtc - displayedAsUtc;
    timestamp += correction;
    if (correction === 0) break;
  }
  const result = new Date(timestamp);
  const check = Object.fromEntries(formatter.formatToParts(result).map(({ type, value }) => [type, value]));
  if (
    Number(check.year) !== date.getUTCFullYear()
    || Number(check.month) !== date.getUTCMonth() + 1
    || Number(check.day) !== date.getUTCDate()
    || Number(check.hour) !== hour
    || Number(check.minute) !== minute
  ) {
    throw new BadRequestException('The attendance time is not valid in the clinic timezone.');
  }
  return result;
}

function normalizePhone(value: string): string {
  const normalized = value.trim().replace(/[\s().-]/g, '');
  if (!/^\+?[1-9]\d{6,14}$/.test(normalized)) {
    throw new BadRequestException('Enter a valid mobile number with 7 to 15 digits.');
  }
  return normalized;
}

function normalizeEmail(value?: string | null): string | null {
  const normalized = value?.trim().toLowerCase();
  return normalized || null;
}

function dateRangeOverlap(startDate: Date, endDate: Date) {
  return {
    startDate: { lte: endDate },
    endDate: { gte: startDate },
  };
}

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(StaffInvitationEmailService)
    private readonly invitationEmail?: StaffInvitationEmailSender,
  ) {}

  private async sendInvitationEmail(
    email: string,
    staffName: string,
    token: string,
  ): Promise<StaffInvitationEmailResult & { recipient: string }> {
    if (!this.invitationEmail) {
      return {
        status: 'not_configured',
        recipient: email,
        message: 'Invitation email is not configured. Set RESEND_API_KEY and EMAIL_FROM in Vercel.',
      };
    }

    try {
      return {
        ...(await this.invitationEmail.sendInvitation(email, staffName, token)),
        recipient: email,
      };
    } catch (error) {
      console.error('Staff invitation email delivery failed.', error);
      return {
        status: 'failed',
        recipient: email,
        message: 'The email service could not be reached. Copy the one-time invitation link and share it manually.',
      };
    }
  }

  private isManager(user: AuthenticatedUser): boolean {
    const roles = user.roles?.length ? user.roles : [user.role];
    return roles.some((role) => MANAGER_ROLES.includes(role));
  }

  private throwOnTransactionConflict(error: unknown, message: string): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError
      && (error.code === 'P2002' || error.code === 'P2034')
    ) {
      throw new ConflictException(message);
    }
    throw error;
  }

  private async hasPermission(
    user: AuthenticatedUser,
    moduleKey: string,
    actionKey: string,
  ): Promise<boolean> {
    const account = await this.prisma.user.findFirst({
      where: { id: user.sub, clinicId: user.clinicId, active: true },
      select: { role: true, staffRoleId: true, roleAssignments: { select: { role: true } } },
    });
    if (!account) return false;
    const roles = [...new Set([account.role, ...account.roleAssignments.map((assignment) => assignment.role)])];
    const hasNurseAccess = roles.some((role) => role === UserRole.NURSE || role === UserRole.RECEPTIONIST);
    const override = await this.prisma.staffUserPermissionOverride.findUnique({
      where: {
        clinicId_userId_moduleKey_actionKey: {
          clinicId: user.clinicId,
          userId: user.sub,
          moduleKey,
          actionKey,
        },
      },
      select: { allowed: true },
    });
    if (override && !(hasNurseAccess && isNurseRestrictedPermission(moduleKey, actionKey))) {
      return override.allowed;
    }
    if (roles.some((role) => MANAGER_ROLES.includes(role))) return true;
    if (hasNurseAccess && isNurseRestrictedPermission(moduleKey, actionKey)) return false;
    const systemRoles = [...new Set(roles.map((role) =>
      role === UserRole.RECEPTIONIST ? UserRole.NURSE : role
    ).filter((role) => role !== UserRole.CUSTOM))];
    const roleFilters: Prisma.StaffRoleWhereInput[] = [];
    if (account.staffRoleId) roleFilters.push({ id: account.staffRoleId });
    if (systemRoles.length) roleFilters.push({ systemRole: { in: systemRoles } });
    if (!roleFilters.length) return false;
    const assignedRoles = await this.prisma.staffRole.findMany({
      where: { clinicId: user.clinicId, OR: roleFilters },
      include: { permissions: true },
    });
    return assignedRoles.some((role) => this.roleWithPermissions(role).permissions.some((permission) =>
      permission.moduleKey === moduleKey
      && permission.enabled
      && (permission.actionKey === actionKey || (actionKey !== 'manage' && permission.actionKey === 'manage'))
    ));
  }

  private async ensureBuiltInRoles(clinicId: string): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const nurseCandidates = await transaction.staffRole.findMany({
        where: {
          clinicId,
          OR: [
            { key: 'NURSE' },
            { key: 'RECEPTIONIST' },
            { systemRole: UserRole.NURSE },
            { systemRole: UserRole.RECEPTIONIST },
          ],
        },
        select: { id: true, key: true, systemRole: true },
      });
      const nurseTarget = nurseCandidates.find((role) => role.key === 'NURSE' && role.systemRole === UserRole.NURSE)
        ?? nurseCandidates.find((role) => role.systemRole === UserRole.NURSE)
        ?? nurseCandidates.find((role) => role.key === 'NURSE')
        ?? nurseCandidates.find((role) => role.key === 'RECEPTIONIST')
        ?? null;

      let targetId: string | null = nurseTarget?.id ?? null;
      if (!targetId) {
        const created = await transaction.staffRole.create({
          data: {
            clinicId,
            key: 'NURSE',
            name: 'Front Office + Nurse',
            systemRole: UserRole.NURSE,
            isBuiltIn: true,
          },
          select: { id: true },
        });
        targetId = created.id;
      } else {
        const nurseRoleIds = nurseCandidates.map((role) => role.id);
        for (const legacy of nurseCandidates.filter((role) => role.id !== targetId)) {
          await transaction.staffProfile.updateMany({
            where: { clinicId, roleId: legacy.id },
            data: { roleId: targetId },
          });
        }
        await transaction.user.updateMany({
          where: {
            clinicId,
            staffRoleId: { in: nurseRoleIds },
            role: { in: [UserRole.NURSE, UserRole.RECEPTIONIST] },
          },
          data: { staffRoleId: targetId, role: UserRole.NURSE },
        });
        const combinedRoleUsers = await transaction.user.findMany({
          where: { clinicId, staffRoleId: targetId, role: UserRole.NURSE },
          select: { id: true },
        });
        if (combinedRoleUsers.length) {
          await transaction.userRoleAssignment.deleteMany({
            where: {
              clinicId,
              userId: { in: combinedRoleUsers.map((user) => user.id) },
              role: UserRole.RECEPTIONIST,
            },
          });
        }
        for (const legacy of nurseCandidates.filter((role) => role.id !== targetId)) {
          await transaction.staffRole.delete({ where: { clinicId_id: { clinicId, id: legacy.id } } });
        }
        await transaction.staffRole.update({
          where: { clinicId_id: { clinicId, id: targetId } },
          data: {
            key: 'NURSE',
            name: 'Front Office + Nurse',
            systemRole: UserRole.NURSE,
            isBuiltIn: true,
          },
        });
      }

      for (const role of BUILT_IN_STAFF_ROLES) {
        if (role.key === UserRole.NURSE) continue;
        await transaction.staffRole.upsert({
          where: { clinicId_key: { clinicId, key: role.key } },
          create: {
            clinicId,
            key: role.key,
            name: role.name,
            systemRole: role.systemRole,
            isBuiltIn: true,
          },
          update: { name: role.name, systemRole: role.systemRole, isBuiltIn: true },
        });
      }
    });
  }

  private roleWithPermissions(role: {
    id: string;
    key: string;
    name: string;
    systemRole: UserRole | null;
    isBuiltIn: boolean;
    permissions: Array<{ moduleKey: string; actionKey: string; enabled: boolean }>;
  }) {
    const overrides = new Map(
      role.permissions.map((permission) => [
        `${permission.moduleKey}:${permission.actionKey}`,
        permission.enabled,
      ]),
    );
    return {
      id: role.id,
      key: role.key,
      name: role.name,
      systemRole: role.systemRole,
      isBuiltIn: role.isBuiltIn,
      permissions: STAFF_MODULES.flatMap((module) => STAFF_ACTIONS.map((action) => ({
        moduleKey: module.key,
        actionKey: action,
        enabled: role.systemRole === UserRole.NURSE && isNurseRestrictedPermission(module.key, action)
          ? false
          : overrides.has(`${module.key}:${action}`)
            ? overrides.get(`${module.key}:${action}`)!
            : role.systemRole
              ? defaultRolePermission(role.systemRole, module.key, action)
              : false,
      }))),
    };
  }

  async listRoles(clinicId: string) {
    await this.ensureBuiltInRoles(clinicId);
    const roles = await this.prisma.staffRole.findMany({
      where: { clinicId },
      include: { permissions: true, _count: { select: { staffProfiles: true } } },
      orderBy: [{ isBuiltIn: 'desc' }, { name: 'asc' }],
    });
    return {
      modules: STAFF_MODULES,
      actions: STAFF_ACTIONS,
      items: roles.map((role) => ({
        ...this.roleWithPermissions(role),
        assignedCount: role._count.staffProfiles,
      })),
    };
  }

  async getMyPermissions(user: AuthenticatedUser) {
    await this.ensureBuiltInRoles(user.clinicId);
    const account = await this.prisma.user.findFirst({
      where: { id: user.sub, clinicId: user.clinicId, active: true },
      select: { role: true, staffRoleId: true, roleAssignments: { select: { role: true } } },
    });
    if (!account) throw new ForbiddenException('Your account is no longer active.');
    const roles = [...new Set([account.role, ...account.roleAssignments.map((assignment) => assignment.role)])];
    if (roles.some((role) => role === UserRole.SUPER_ADMIN || role === UserRole.CLINIC_OWNER || role === UserRole.CLINIC_ADMIN)) {
      return {
        role: account.role,
        roles,
        modules: STAFF_MODULES,
        actions: STAFF_ACTIONS,
        permissions: STAFF_MODULES.flatMap((module) => STAFF_ACTIONS.map((action) => ({
          moduleKey: module.key,
          actionKey: action,
          enabled: true,
        }))),
      };
    }
    const systemRoles = [...new Set(roles.map((role) =>
      role === UserRole.RECEPTIONIST ? UserRole.NURSE : role
    ).filter((role) => role !== UserRole.CUSTOM))];
    const roleFilters: Prisma.StaffRoleWhereInput[] = [];
    if (account.staffRoleId) roleFilters.push({ id: account.staffRoleId });
    if (systemRoles.length) roleFilters.push({ systemRole: { in: systemRoles } });
    const assignedRoles = roleFilters.length
      ? await this.prisma.staffRole.findMany({
          where: { clinicId: user.clinicId, OR: roleFilters },
          include: { permissions: true },
        })
      : [];
    const overrides = await this.prisma.staffUserPermissionOverride.findMany({
      where: { clinicId: user.clinicId, userId: user.sub },
      select: { moduleKey: true, actionKey: true, allowed: true },
    });
    const overrideMap = new Map(
      overrides.map((override) => [`${override.moduleKey}:${override.actionKey}`, override.allowed]),
    );
    const rolePermissions = assignedRoles.map((role) => this.roleWithPermissions(role).permissions);
    const basePermissions = STAFF_MODULES.flatMap((module) => STAFF_ACTIONS.map((action) => ({
      moduleKey: module.key,
      actionKey: action,
      enabled: rolePermissions.some((permissions) => permissions.some((permission) =>
        permission.moduleKey === module.key
        && permission.actionKey === action
        && permission.enabled
      )),
    })));
    return {
      role: account.role,
      roles,
      modules: STAFF_MODULES,
      actions: STAFF_ACTIONS,
      permissions: basePermissions.map((permission) => ({
        ...permission,
        enabled: roles.some((role) => role === UserRole.NURSE || role === UserRole.RECEPTIONIST)
          && isNurseRestrictedPermission(permission.moduleKey, permission.actionKey)
          ? false
          : overrideMap.has(`${permission.moduleKey}:${permission.actionKey}`)
            ? overrideMap.get(`${permission.moduleKey}:${permission.actionKey}`)!
            : permission.enabled,
      })),
    };
  }

  async createRole(actor: AuthenticatedUser, clinicId: string, input: CreateStaffRoleDto) {
    const name = input.name.trim();
    if (!name) throw new BadRequestException('Enter a role name.');
    await this.ensureBuiltInRoles(clinicId);
    const existing = await this.prisma.staffRole.findFirst({
      where: { clinicId, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existing) throw new ConflictException('A role with this name already exists.');
    const permissions = this.normalizePermissionMatrix(input.permissions);
    return this.prisma.$transaction(async (transaction) => {
      const role = await transaction.staffRole.create({
        data: {
          clinicId,
          key: `CUSTOM_${randomUUID().replace(/-/g, '').slice(0, 20)}`,
          name,
          isBuiltIn: false,
        },
      });
      await transaction.staffRolePermission.createMany({
        data: permissions.map((permission) => ({ clinicId, roleId: role.id, ...permission })),
      });
      await writeAuditLog(transaction, {
        clinicId,
        userId: actor.sub,
        action: 'STAFF_ROLE_CREATED',
        resource: 'staff-role',
        resourceId: role.id,
        metadata: { name },
      });
      return this.roleWithPermissions({
        ...role,
        permissions,
      });
    });
  }

  async updateRole(
    actor: AuthenticatedUser,
    clinicId: string,
    roleId: string,
    input: UpdateStaffRoleDto,
  ) {
    await this.ensureBuiltInRoles(clinicId);
    const role = await this.prisma.staffRole.findFirst({ where: { id: roleId, clinicId } });
    if (!role) throw new NotFoundException('Staff role not found.');
    const permissions = this.normalizePermissionMatrix(input.permissions);
    const name = input.name?.trim();
    if (name && !role.isBuiltIn) {
      const duplicate = await this.prisma.staffRole.findFirst({
        where: { clinicId, id: { not: roleId }, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException('A role with this name already exists.');
    }

    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.staffRole.update({
        where: { id: roleId },
        data: name && !role.isBuiltIn ? { name } : {},
      });
      await transaction.staffRolePermission.deleteMany({ where: { clinicId, roleId } });
      await transaction.staffRolePermission.createMany({
        data: permissions.map((permission) => ({ clinicId, roleId, ...permission })),
      });
      await transaction.user.updateMany({
        where: { clinicId, staffRoleId: roleId },
        data: { updatedAt: new Date() },
      });
      await transaction.refreshSession.updateMany({
        where: { user: { clinicId, staffRoleId: roleId }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAuditLog(transaction, {
        clinicId,
        userId: actor.sub,
        action: 'STAFF_ROLE_PERMISSIONS_UPDATED',
        resource: 'staff-role',
        resourceId: roleId,
        metadata: { nameChanged: Boolean(name && !role.isBuiltIn) },
      });
      return this.roleWithPermissions({ ...updated, permissions });
    });
  }

  private normalizePermissionMatrix(
    permissions: Array<{ moduleKey: string; actionKey: string; enabled: boolean }>,
  ) {
    const expected = STAFF_MODULES.length * STAFF_ACTIONS.length;
    if (!Array.isArray(permissions) || permissions.length !== expected) {
      throw new BadRequestException('Submit a complete permission matrix for this role.');
    }
    const unique = new Set<string>();
    for (const permission of permissions) {
      if (
        !isStaffModuleKey(permission.moduleKey)
        || !isStaffAction(permission.actionKey)
        || typeof permission.enabled !== 'boolean'
      ) {
        throw new BadRequestException('The permission matrix contains an invalid entry.');
      }
      const key = `${permission.moduleKey}:${permission.actionKey}`;
      if (unique.has(key)) throw new BadRequestException('The permission matrix contains duplicate entries.');
      unique.add(key);
    }
    return permissions;
  }

  async listMembers(clinicId: string, query: StaffListQueryDto) {
    await this.ensureBuiltInRoles(clinicId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const search = query.search?.trim();
    const where: Prisma.StaffProfileWhereInput = {
      clinicId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.roleId ? { roleId: query.roleId } : {}),
      ...(query.department ? { department: query.department } : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { employeeId: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total, statusCounts, loginCount] = await Promise.all([
      this.prisma.staffProfile.findMany({
        where,
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          phone: true,
          email: true,
          jobTitle: true,
          department: true,
          joiningDate: true,
          employmentType: true,
          status: true,
          role: { select: { id: true, key: true, name: true, systemRole: true } },
          loginUser: {
            select: {
              id: true,
              email: true,
              active: true,
              role: true,
              roleAssignments: { select: { role: true } },
              auditLogs: {
                where: { action: 'AUTH_LOGIN' },
                orderBy: { createdAt: 'desc' },
                take: 1,
                select: { createdAt: true },
              },
            },
          },
        },
        orderBy: [{ firstName: query.sortOrder ?? 'asc' }, { lastName: query.sortOrder ?? 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.staffProfile.count({ where }),
      this.prisma.staffProfile.groupBy({
        by: ['status'],
        where: { clinicId },
        _count: { _all: true },
      }),
      this.prisma.staffProfile.count({ where: { clinicId, loginUser: { active: true } } }),
    ]);
    const allCount = await this.prisma.staffProfile.count({ where: { clinicId } });
    return {
      items: items.map((item) => ({
        ...item,
        loginAccessEnabled: item.loginUser?.active ?? false,
        loginRoles: item.loginUser
          ? [...new Set([item.loginUser.role, ...item.loginUser.roleAssignments.map((assignment) => assignment.role)])]
          : [],
        lastLoginAt: item.loginUser?.auditLogs[0]?.createdAt ?? null,
        loginUser: undefined,
      })),
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
      summary: {
        totalMembers: allCount,
        active: statusCounts.find((row) => row.status === StaffStatus.ACTIVE)?._count._all ?? 0,
        inactive: statusCounts.find((row) => row.status === StaffStatus.INACTIVE)?._count._all ?? 0,
        suspended: statusCounts.find((row) => row.status === StaffStatus.SUSPENDED)?._count._all ?? 0,
        withLogin: loginCount,
      },
    };
  }

  async getMember(clinicId: string, id: string) {
    const profile = await this.prisma.staffProfile.findFirst({
      where: { id, clinicId },
      include: {
        role: { include: { permissions: true } },
        manager: { select: { id: true, employeeId: true, firstName: true, lastName: true } },
        loginUser: {
          select: {
            id: true,
            email: true,
            active: true,
            auditLogs: {
              where: { action: 'AUTH_LOGIN' },
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { createdAt: true },
            },
          },
        },
        attendanceRecords: {
          orderBy: { attendanceDate: 'desc' },
          take: 30,
        },
        leaveRequests: {
          orderBy: { createdAt: 'desc' },
          take: 30,
          select: {
            id: true,
            leaveType: true,
            startDate: true,
            endDate: true,
            numberOfDays: true,
            status: true,
            rejectionRemarks: true,
            createdAt: true,
          },
        },
      },
    });
    if (!profile) throw new NotFoundException('Staff member not found.');
    return {
      ...profile,
      role: this.roleWithPermissions(profile.role),
      loginAccessEnabled: profile.loginUser?.active ?? false,
      lastLoginAt: profile.loginUser?.auditLogs[0]?.createdAt ?? null,
      loginUser: undefined,
    };
  }

  async getMyMember(user: AuthenticatedUser) {
    const profile = await this.prisma.staffProfile.findFirst({
      where: { clinicId: user.clinicId, loginUserId: user.sub },
      select: { id: true },
    });
    if (!profile) throw new ForbiddenException('Your account is not linked to a staff profile.');
    return this.getMember(user.clinicId, profile.id);
  }

  private async nextEmployeeId(transaction: Prisma.TransactionClient, clinicId: string): Promise<string> {
    await transaction.staffIdSequence.createMany({
      data: [{ clinicId, lastOrdinal: 0 }],
      skipDuplicates: true,
    });
    const sequence = await transaction.staffIdSequence.update({
      where: { clinicId },
      data: { lastOrdinal: { increment: 1 } },
      select: { lastOrdinal: true },
    });
    return `EMP-${String(sequence.lastOrdinal).padStart(5, '0')}`;
  }

  private async createInvitation(
    transaction: Prisma.TransactionClient,
    user: AuthenticatedUser,
    clinicId: string,
    staffId: string,
    staffRoleId: string,
    systemRole: UserRole | null,
    existingUserId?: string,
  ): Promise<{ token: string; loginUserId: string }> {
    const token = randomBytes(32).toString('base64url');
    let loginUserId = existingUserId;
    if (!loginUserId) {
      throw new BadRequestException('A staff login account must be prepared before creating an invitation.');
    }
    await transaction.staffInvitation.updateMany({
      where: { clinicId, staffId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await transaction.staffInvitation.create({
      data: {
        clinicId,
        staffId,
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        createdById: user.sub,
      },
    });
    await transaction.user.update({
      where: { id: loginUserId },
      data: {
        role: systemRole ?? UserRole.CUSTOM,
        staffRoleId,
        active: false,
      },
    });
    return { token, loginUserId };
  }

  async createMember(user: AuthenticatedUser, input: CreateStaffDto) {
    const role = await this.prisma.staffRole.findFirst({
      where: { id: input.roleId, clinicId: user.clinicId },
    });
    if (!role) throw new NotFoundException('Select a role belonging to this clinic.');
    const phone = normalizePhone(input.phone);
    const email = normalizeEmail(input.email);
    const loginAccess = input.loginAccess === true;
    const additionalRoleIds = input.additionalRoleIds ?? [];
    if (loginAccess && !email) throw new BadRequestException('Email is required when login access is enabled.');
    if (additionalRoleIds.length && !loginAccess) {
      throw new BadRequestException('Additional roles require login access.');
    }
    const additionalRoles = additionalRoleIds.length
      ? await this.prisma.staffRole.findMany({
          where: { id: { in: additionalRoleIds }, clinicId: user.clinicId },
          select: { id: true, systemRole: true },
        })
      : [];
    if (additionalRoles.length !== additionalRoleIds.length || additionalRoles.some((item) => !item.systemRole)) {
      throw new BadRequestException('Additional access roles must be built-in roles in this clinic.');
    }
    const additionalSystemRoles = additionalRoles.map((item) => item.systemRole!);
    if (
      new Set(additionalSystemRoles).size !== additionalSystemRoles.length
      || (role.systemRole && additionalSystemRoles.includes(role.systemRole))
    ) {
      throw new BadRequestException('Choose each system role only once.');
    }
    const requestedRoles = [...new Set([role.systemRole ?? UserRole.CUSTOM, ...additionalSystemRoles])];
    if (
      (loginAccess || requestedRoles.some((requestedRole) => MANAGER_ROLES.includes(requestedRole)))
      && !(await this.hasPermission(user, 'team_staff', 'manage'))
    ) {
      throw new ForbiddenException('Managing staff login access or administrator roles requires staff-management permission.');
    }
    if (loginAccess && (input.status ?? StaffStatus.ACTIVE) !== StaffStatus.ACTIVE) {
      throw new BadRequestException('Login access can only be enabled for active staff.');
    }
    if (input.dateOfBirth) {
      const dob = dateOnly(input.dateOfBirth, 'Date of birth');
      if (dob > new Date(new Date().toISOString().slice(0, 10))) {
        throw new BadRequestException('Date of birth cannot be in the future.');
      }
    }
    const joiningDate = dateOnly(input.joiningDate, 'Joining date');
    validateStaffDataUrl(input.photoDataUrl, ['image/jpeg', 'image/png', 'image/webp'], 2 * 1024 * 1024, 'Profile photo');
    validateStaffDataUrl(input.signatureDataUrl, ['image/jpeg', 'image/png', 'image/webp'], 1 * 1024 * 1024, 'Signature');
    if (input.reportingManagerId) {
      const manager = await this.prisma.staffProfile.findFirst({
        where: { id: input.reportingManagerId, clinicId: user.clinicId, status: StaffStatus.ACTIVE },
        select: { id: true },
      });
      if (!manager) throw new BadRequestException('Select an active reporting manager in this clinic.');
    }
    const duplicate = await this.prisma.staffProfile.findFirst({
      where: {
        clinicId: user.clinicId,
        OR: [{ phone }, ...(email ? [{ email }] : [])],
      },
      select: { id: true },
    });
    if (duplicate) throw new ConflictException('A staff profile already uses this mobile number or email.');

    let existingUser: {
      id: string;
      clinicId: string;
      active: boolean;
      role: UserRole;
      staffProfile: { id: string } | null;
      roleAssignments: Array<{ role: UserRole }>;
    } | null = null;
    if (loginAccess && email) {
      existingUser = await this.prisma.user.findUnique({
        where: { email },
        select: {
          id: true,
          clinicId: true,
          active: true,
          role: true,
          staffProfile: { select: { id: true } },
          roleAssignments: { select: { role: true } },
        },
      });
      if (existingUser && (
        existingUser.clinicId !== user.clinicId
        || existingUser.staffProfile
        || !existingUser.active
      )) {
        throw new ConflictException('This email is already linked to an account. Use a unique active clinic account.');
      }
      if (
        existingUser
        && (existingUser.role === UserRole.CLINIC_OWNER || existingUser.role === UserRole.SUPER_ADMIN)
      ) {
        throw new ConflictException('Administrator accounts cannot be reassigned to a staff profile.');
      }
    }

    const result = await this.prisma.$transaction(async (transaction) => {
      const employeeId = await this.nextEmployeeId(transaction, user.clinicId);
      let loginUserId = existingUser?.id;
      if (loginAccess && !loginUserId && email) {
        const temporaryPassword = randomBytes(32).toString('base64url');
        const passwordHash = await hash(temporaryPassword, 12);
        const loginUser = await transaction.user.create({
          data: {
            clinicId: user.clinicId,
            email,
            mobile: phone,
            username: employeeId,
            passwordHash,
            role: role.systemRole ?? UserRole.CUSTOM,
            staffRoleId: role.id,
            active: false,
          },
          select: { id: true },
        });
        loginUserId = loginUser.id;
      }
      if (loginAccess && loginUserId) {
        const existingRoles = new Set([
          ...(existingUser
            ? [existingUser.role, ...existingUser.roleAssignments.map((assignment) => assignment.role)]
            : []),
        ]);
        const baseRole = existingUser?.role ?? role.systemRole ?? UserRole.CUSTOM;
        const rolesToAssign = requestedRoles.filter((requestedRole) =>
          requestedRole !== baseRole && !existingRoles.has(requestedRole)
        );
        if (rolesToAssign.length) {
          await transaction.userRoleAssignment.createMany({
            data: rolesToAssign.map((assignedRole) => ({
              clinicId: user.clinicId,
              userId: loginUserId!,
              role: assignedRole,
            })),
            skipDuplicates: true,
          });
        }
      }
      const member = await transaction.staffProfile.create({
        data: {
          clinicId: user.clinicId,
          employeeId,
          firstName: input.firstName.trim(),
          lastName: input.lastName?.trim() ?? '',
          dateOfBirth: input.dateOfBirth ? dateOnly(input.dateOfBirth, 'Date of birth') : null,
          gender: input.gender ?? null,
          phone,
          email,
          address: input.address?.trim() || null,
          photoDataUrl: input.photoDataUrl ?? null,
          signatureDataUrl: input.signatureDataUrl ?? null,
          jobTitle: input.jobTitle.trim(),
          department: input.department,
          roleId: role.id,
          joiningDate,
          employmentType: input.employmentType,
          status: input.status ?? StaffStatus.ACTIVE,
          reportingManagerId: input.reportingManagerId ?? null,
          loginUserId: loginUserId ?? null,
          createdById: user.sub,
        },
        select: { id: true, employeeId: true, firstName: true, lastName: true, email: true, status: true },
      });
      let invitationToken: string | null = null;
      if (loginAccess && loginUserId && !existingUser) {
        const invitation = await this.createInvitation(
          transaction,
          user,
          user.clinicId,
          member.id,
          role.id,
          role.systemRole,
          loginUserId,
        );
        invitationToken = invitation.token;
      } else if (loginAccess && loginUserId && existingUser) {
        await transaction.user.update({
          where: { id: loginUserId },
          data: {
            staffRoleId: role.id,
          },
        });
      }
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'STAFF_PROFILE_CREATED',
        resource: 'staff-profile',
        resourceId: member.id,
        metadata: { employeeId, roleId: role.id, additionalRoleIds, loginAccessRequested: loginAccess },
      });
      return { member, invitationToken };
    });
    const emailDelivery = result.invitationToken && result.member.email
      ? await this.sendInvitationEmail(
          result.member.email,
          `${result.member.firstName} ${result.member.lastName}`.trim(),
          result.invitationToken,
        )
      : null;
    return {
      ...result,
      invitationToken: emailDelivery?.status === 'sent' ? null : result.invitationToken,
      ...(emailDelivery ? { emailDelivery } : {}),
    };
  }

  async updateMember(user: AuthenticatedUser, clinicId: string, id: string, input: UpdateStaffDto) {
    const existing = await this.prisma.staffProfile.findFirst({
      where: { id, clinicId },
      include: {
        role: true,
        loginUser: {
          select: {
            id: true,
            active: true,
            email: true,
            role: true,
            roleAssignments: { select: { role: true } },
          },
        },
      },
    });
    if (!existing) throw new NotFoundException('Staff member not found.');
    const data: Prisma.StaffProfileUncheckedUpdateInput = {};
    if (input.firstName !== undefined) data.firstName = input.firstName.trim();
    if (input.lastName !== undefined) data.lastName = input.lastName.trim();
    if (input.dateOfBirth !== undefined) {
      const dateOfBirth = input.dateOfBirth ? dateOnly(input.dateOfBirth, 'Date of birth') : null;
      if (dateOfBirth && dateOfBirth > dateOnly(new Date().toISOString().slice(0, 10), 'Today')) {
        throw new BadRequestException('Date of birth cannot be in the future.');
      }
      data.dateOfBirth = dateOfBirth;
    }
    if (input.gender !== undefined) data.gender = input.gender;
    if (input.phone !== undefined) data.phone = normalizePhone(input.phone);
    if (input.email !== undefined) data.email = normalizeEmail(input.email);
    if (input.address !== undefined) data.address = input.address?.trim() || null;
    if (input.photoDataUrl !== undefined) {
      validateStaffDataUrl(input.photoDataUrl ?? undefined, ['image/jpeg', 'image/png', 'image/webp'], 2 * 1024 * 1024, 'Profile photo');
      data.photoDataUrl = input.photoDataUrl;
    }
    if (input.signatureDataUrl !== undefined) {
      validateStaffDataUrl(input.signatureDataUrl ?? undefined, ['image/jpeg', 'image/png', 'image/webp'], 1 * 1024 * 1024, 'Signature');
      data.signatureDataUrl = input.signatureDataUrl;
    }
    if (input.jobTitle !== undefined) data.jobTitle = input.jobTitle.trim();
    if (input.department !== undefined) data.department = input.department;
    if (input.joiningDate !== undefined) {
      data.joiningDate = dateOnly(input.joiningDate, 'Joining date');
    }
    if (input.employmentType !== undefined) data.employmentType = input.employmentType;
    if (input.status !== undefined) data.status = input.status;
    if (input.reportingManagerId !== undefined) data.reportingManagerId = input.reportingManagerId;
    const nextRole = input.roleId
      ? await this.prisma.staffRole.findFirst({ where: { id: input.roleId, clinicId } })
      : existing.role;
    if (!nextRole) throw new NotFoundException('Select a role belonging to this clinic.');
    if (input.roleId) data.roleId = nextRole.id;
    const roleAssignmentsProvided = input.additionalRoleIds !== undefined;
    if (roleAssignmentsProvided && !existing.loginUserId) {
      throw new BadRequestException('Additional access roles require an existing login account.');
    }
    const additionalRoles = roleAssignmentsProvided && input.additionalRoleIds!.length
      ? await this.prisma.staffRole.findMany({
          where: { id: { in: input.additionalRoleIds }, clinicId },
          select: { id: true, systemRole: true },
        })
      : [];
    if (
      additionalRoles.length !== (input.additionalRoleIds?.length ?? 0)
      || additionalRoles.some((item) => !item.systemRole)
    ) {
      throw new BadRequestException('Additional access roles must be built-in roles in this clinic.');
    }
    const additionalSystemRoles = additionalRoles.map((item) => item.systemRole!);
    if (
      new Set(additionalSystemRoles).size !== additionalSystemRoles.length
      || (nextRole.systemRole && additionalSystemRoles.includes(nextRole.systemRole))
    ) {
      throw new BadRequestException('Choose each system role only once.');
    }
    const normalizedEmail = input.email !== undefined ? normalizeEmail(input.email) : undefined;
    const roleChanged = nextRole.id !== existing.roleId;
    const targetAccountRole = nextRole.systemRole ?? UserRole.CUSTOM;
    const desiredRoleAssignments = additionalSystemRoles.filter((role) => role !== targetAccountRole);
    const currentRoleAssignments = existing.loginUser?.roleAssignments.map((assignment) => assignment.role) ?? [];
    const accessRolesChanged = roleAssignmentsProvided && (
      existing.loginUser?.role !== targetAccountRole
      || [...currentRoleAssignments].sort().join(',') !== [...desiredRoleAssignments].sort().join(',')
    );
    const statusChanged = input.status !== undefined && input.status !== existing.status;
    const loginEmailChanged = Boolean(
      existing.loginUserId
      && normalizedEmail !== undefined
      && normalizedEmail !== existing.loginUser?.email,
    );
    if (roleChanged && !(await this.hasPermission(user, 'team_staff', 'manage'))) {
      throw new ForbiddenException('Assigning staff roles requires staff-management permission.');
    }
    if (statusChanged && !(await this.hasPermission(user, 'team_staff', 'manage'))) {
      throw new ForbiddenException('Changing staff status requires staff-management permission.');
    }
    const normalizedPhone = input.phone !== undefined ? normalizePhone(input.phone) : undefined;
    if (existing.loginUserId && normalizedEmail !== undefined) {
      if (!normalizedEmail) throw new BadRequestException('Staff with login access must keep an email address.');
      const emailOwner = await this.prisma.user.findFirst({
        where: { email: normalizedEmail, id: { not: existing.loginUserId } },
        select: { id: true },
      });
      if (emailOwner) throw new ConflictException('This email is already used by another clinic account.');
    }
    if (normalizedEmail || normalizedPhone) {
      const duplicate = await this.prisma.staffProfile.findFirst({
        where: {
          clinicId,
          id: { not: id },
          OR: [
            ...(normalizedEmail ? [{ email: normalizedEmail }] : []),
            ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
          ],
        },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException('Another staff profile already uses this mobile number or email.');
    }
    if (input.reportingManagerId) {
      const manager = await this.prisma.staffProfile.findFirst({
        where: { id: input.reportingManagerId, clinicId, status: StaffStatus.ACTIVE },
        select: { id: true },
      });
      if (!manager) throw new BadRequestException('Select an active reporting manager in this clinic.');
      if (input.reportingManagerId === id) {
        throw new BadRequestException('A staff member cannot report to themselves.');
      }
    }
    let invitationToken: string | null = null;
    const updated = await this.prisma.$transaction(async (transaction) => {
      const member = await transaction.staffProfile.update({
        where: { id },
        data,
        include: { role: { include: { permissions: true } } },
      });
      if (existing.loginUserId && (roleChanged || accessRolesChanged || statusChanged || loginEmailChanged)) {
        const pendingInvitation = await transaction.staffInvitation.findFirst({
          where: { clinicId, staffId: id, acceptedAt: null, revokedAt: null },
          select: { id: true },
        });
        if (
          pendingInvitation
          && (roleChanged || accessRolesChanged || (input.status !== undefined && input.status !== StaffStatus.ACTIVE))
        ) {
          await transaction.staffInvitation.update({
            where: { id: pendingInvitation.id },
            data: { revokedAt: new Date() },
          });
        }
        await transaction.user.update({
          where: { id: existing.loginUserId },
          data: {
            ...(roleChanged || accessRolesChanged
              ? { role: nextRole.systemRole ?? UserRole.CUSTOM, staffRoleId: nextRole.id }
              : {}),
            ...(loginEmailChanged ? { email: normalizedEmail! } : {}),
            ...(normalizedPhone ? { mobile: normalizedPhone } : {}),
            ...(input.status !== undefined && input.status !== StaffStatus.ACTIVE
              ? { active: false }
              : {}),
          },
        });
        if (accessRolesChanged) {
          await transaction.userRoleAssignment.deleteMany({
            where: { clinicId, userId: existing.loginUserId },
          });
          if (desiredRoleAssignments.length) {
            await transaction.userRoleAssignment.createMany({
              data: desiredRoleAssignments.map((role) => ({
                clinicId,
                userId: existing.loginUserId!,
                role,
              })),
              skipDuplicates: true,
            });
          }
        }
        await transaction.refreshSession.updateMany({
          where: { userId: existing.loginUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (
          (roleChanged || accessRolesChanged)
          && pendingInvitation
          && existing.loginUser?.active === false
          && (input.status ?? existing.status) === StaffStatus.ACTIVE
        ) {
          const invitation = await this.createInvitation(
            transaction,
            user,
            clinicId,
            id,
            nextRole.id,
            nextRole.systemRole,
            existing.loginUserId,
          );
          invitationToken = invitation.token;
          await writeAuditLog(transaction, {
            clinicId,
            userId: user.sub,
            action: 'STAFF_LOGIN_INVITED',
            resource: 'staff-profile',
            resourceId: id,
          });
        }
      }
      await writeAuditLog(transaction, {
        clinicId,
        userId: user.sub,
        action: 'STAFF_PROFILE_UPDATED',
        resource: 'staff-profile',
        resourceId: id,
        metadata: { fields: Object.keys(input) },
      });
      return transaction.staffProfile.findUniqueOrThrow({
        where: { id },
        include: { role: { include: { permissions: true } }, loginUser: { select: { active: true } } },
      });
    });
    const emailDelivery = invitationToken && updated.email
      ? await this.sendInvitationEmail(
          updated.email,
          `${updated.firstName} ${updated.lastName}`.trim(),
          invitationToken,
        )
      : null;
    return {
      ...updated,
      role: this.roleWithPermissions(updated.role),
      loginAccessEnabled: updated.loginUser?.active ?? false,
      invitationToken: emailDelivery?.status === 'sent' ? null : invitationToken,
      ...(emailDelivery ? { emailDelivery } : {}),
    };
  }

  async setLoginAccess(user: AuthenticatedUser, clinicId: string, staffId: string, enabled: boolean) {
    const profile = await this.prisma.staffProfile.findFirst({
      where: { id: staffId, clinicId },
      include: {
        role: true,
        loginUser: {
          select: {
            id: true,
            email: true,
            active: true,
            role: true,
            roleAssignments: { select: { role: true } },
          },
        },
      },
    });
    if (!profile) throw new NotFoundException('Staff member not found.');
    if (!enabled) {
      if (!profile.loginUserId) return { loginAccessEnabled: false };
      await this.prisma.$transaction(async (transaction) => {
        await transaction.user.update({ where: { id: profile.loginUserId! }, data: { active: false } });
        await transaction.refreshSession.updateMany({
          where: { userId: profile.loginUserId!, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await transaction.staffInvitation.updateMany({
          where: { clinicId, staffId, acceptedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog(transaction, {
          clinicId,
          userId: user.sub,
          action: 'STAFF_LOGIN_DISABLED',
          resource: 'staff-profile',
          resourceId: staffId,
        });
      });
      return { loginAccessEnabled: false };
    }
    if (profile.status !== StaffStatus.ACTIVE) {
      throw new BadRequestException('Set the staff member to Active before enabling login access.');
    }
    if (!profile.email) throw new BadRequestException('Add an email address before enabling login access.');
    if (profile.loginUser?.active) return { loginAccessEnabled: true, invitationToken: null };
    const result = await this.prisma.$transaction(async (transaction) => {
      let loginUserId = profile.loginUserId;
      let existingUser: {
        id: string;
        email: string;
        active: boolean;
        role: UserRole;
        roleAssignments: Array<{ role: UserRole }>;
        clinicId?: string;
        staffProfile?: { id: string } | null;
      } | null = profile.loginUser;
      if (!loginUserId) {
        existingUser = await transaction.user.findUnique({
          where: { email: profile.email! },
          select: {
            id: true,
            email: true,
            clinicId: true,
            active: true,
            role: true,
            roleAssignments: { select: { role: true } },
            staffProfile: { select: { id: true } },
          },
        });
        if (existingUser) {
          if (existingUser.clinicId !== clinicId || existingUser.staffProfile) {
            throw new ConflictException('This email is already linked to another account.');
          }
          loginUserId = existingUser.id;
        } else {
          const tempPasswordHash = await hash(randomBytes(32).toString('base64url'), 12);
          const createdUser = await transaction.user.create({
            data: {
              clinicId,
              email: profile.email!,
              mobile: profile.phone,
              username: profile.employeeId,
              passwordHash: tempPasswordHash,
              role: profile.role.systemRole ?? UserRole.CUSTOM,
              staffRoleId: profile.roleId,
              active: false,
            },
            select: { id: true },
          });
          loginUserId = createdUser.id;
        }
        await transaction.staffProfile.update({
          where: { id: staffId },
          data: { loginUserId },
        });
      }
      if (existingUser && (
        existingUser.role === UserRole.CLINIC_OWNER
        || existingUser.role === UserRole.SUPER_ADMIN
      )) {
        throw new ConflictException('Administrator accounts cannot be reassigned to a staff profile.');
      }
      const existingActiveAccount = existingUser?.active ?? false;
      if (existingUser) {
        const desiredRole = profile.role.systemRole ?? UserRole.CUSTOM;
        const rolesToAssign = existingActiveAccount
          ? [desiredRole].filter((role) =>
              role !== existingUser.role
              && role !== UserRole.CUSTOM
              && !existingUser.roleAssignments.some((assignment) => assignment.role === role)
            )
          : [existingUser.role].filter((role) =>
              role !== desiredRole
              && role !== UserRole.CUSTOM
              && !existingUser.roleAssignments.some((assignment) => assignment.role === role)
            );
        if (rolesToAssign.length) {
          await transaction.userRoleAssignment.createMany({
            data: rolesToAssign.map((role) => ({
              clinicId,
              userId: loginUserId!,
              role,
            })),
            skipDuplicates: true,
          });
        }
      }
      if (existingActiveAccount) {
        await transaction.user.update({
          where: { id: loginUserId! },
          data: { staffRoleId: profile.roleId },
        });
        await transaction.refreshSession.updateMany({
          where: { userId: loginUserId!, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog(transaction, {
          clinicId,
          userId: user.sub,
          action: 'STAFF_LOGIN_ENABLED',
          resource: 'staff-profile',
          resourceId: staffId,
        });
        return { loginAccessEnabled: true, token: null };
      }
      const invitation = await this.createInvitation(
        transaction,
        user,
        clinicId,
        staffId,
        profile.roleId,
        profile.role.systemRole,
        loginUserId,
      );
      await writeAuditLog(transaction, {
        clinicId,
        userId: user.sub,
        action: 'STAFF_LOGIN_INVITED',
        resource: 'staff-profile',
        resourceId: staffId,
      });
      return { loginAccessEnabled: false, token: invitation.token };
    });
    const emailDelivery = result.token
      ? await this.sendInvitationEmail(
          profile.email,
          `${profile.firstName} ${profile.lastName}`.trim(),
          result.token,
        )
      : null;
    return {
      loginAccessEnabled: result.loginAccessEnabled,
      invitationToken: emailDelivery?.status === 'sent' ? null : result.token,
      ...(emailDelivery ? { emailDelivery } : {}),
    };
  }

  async resetLoginAccess(user: AuthenticatedUser, clinicId: string, staffId: string) {
    const profile = await this.prisma.staffProfile.findFirst({
      where: { id: staffId, clinicId },
      include: { role: true, loginUser: { select: { id: true, email: true, active: true } } },
    });
    if (!profile) throw new NotFoundException('Staff member not found.');
    if (profile.status !== StaffStatus.ACTIVE) {
      throw new BadRequestException('Set the staff member to Active before resetting login access.');
    }
    if (!profile.loginUserId || !profile.loginUser) {
      throw new BadRequestException('This staff member does not have a login account.');
    }
    if (!profile.email || !profile.loginUser.email) {
      throw new BadRequestException('Add an email address before creating a password reset invitation.');
    }

    const invitationToken = await this.prisma.$transaction(async (transaction) => {
      const invitation = await this.createInvitation(
        transaction,
        user,
        clinicId,
        staffId,
        profile.roleId,
        profile.role.systemRole,
        profile.loginUserId!,
      );
      await transaction.refreshSession.updateMany({
        where: { userId: profile.loginUserId!, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAuditLog(transaction, {
        clinicId,
        userId: user.sub,
        action: 'STAFF_PASSWORD_RESET_ISSUED',
        resource: 'staff-profile',
        resourceId: staffId,
      });
      return invitation.token;
    });

    const emailDelivery = await this.sendInvitationEmail(
      profile.email,
      `${profile.firstName} ${profile.lastName}`.trim(),
      invitationToken,
    );
    return {
      loginAccessEnabled: false,
      invitationToken: emailDelivery.status === 'sent' ? null : invitationToken,
      emailDelivery,
    };
  }

  async updateMemberPermissions(
    actor: AuthenticatedUser,
    clinicId: string,
    staffId: string,
    permissions: Array<{ moduleKey: string; actionKey: string; allowed?: boolean }>,
  ) {
    const profile = await this.prisma.staffProfile.findFirst({
      where: { id: staffId, clinicId },
      select: { loginUserId: true },
    });
    if (!profile?.loginUserId) throw new BadRequestException('This staff profile does not have a login account.');

    const unique = new Set<string>();
    for (const permission of permissions) {
      if (!isStaffModuleKey(permission.moduleKey) || !isStaffAction(permission.actionKey)) {
        throw new BadRequestException('The permission override contains an invalid entry.');
      }
      if (permission.allowed !== undefined && typeof permission.allowed !== 'boolean') {
        throw new BadRequestException('Each permission override must be allowed or denied explicitly.');
      }
      const key = `${permission.moduleKey}:${permission.actionKey}`;
      if (unique.has(key)) throw new BadRequestException('The permission overrides contain duplicate entries.');
      unique.add(key);
    }

    await this.prisma.$transaction(async (transaction) => {
      await transaction.staffUserPermissionOverride.deleteMany({
        where: { clinicId, userId: profile.loginUserId! },
      });
      const overrides = permissions.filter((permission) => permission.allowed !== undefined);
      if (overrides.length) {
        await transaction.staffUserPermissionOverride.createMany({
          data: overrides.map((permission) => ({
            clinicId,
            userId: profile.loginUserId!,
            moduleKey: permission.moduleKey,
            actionKey: permission.actionKey,
            allowed: permission.allowed!,
          })),
        });
      }
      await transaction.refreshSession.updateMany({
        where: { userId: profile.loginUserId!, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAuditLog(transaction, {
        clinicId,
        userId: actor.sub,
        action: 'STAFF_PERMISSION_OVERRIDES_UPDATED',
        resource: 'staff-profile',
        resourceId: staffId,
        metadata: { overrideCount: overrides.length },
      });
    });
    return { updated: true, overrideCount: permissions.filter((permission) => permission.allowed !== undefined).length };
  }

  async acceptInvitation(input: AcceptStaffInvitationDto) {
    const tokenHash = createHash('sha256').update(input.token).digest('hex');
    const invitation = await this.prisma.staffInvitation.findUnique({
      where: { tokenHash },
      include: { staff: { include: { loginUser: true } } },
    });
    if (
      !invitation
      || invitation.acceptedAt
      || invitation.revokedAt
      || invitation.expiresAt <= new Date()
      || !invitation.staff.loginUser
      || invitation.staff.status !== StaffStatus.ACTIVE
    ) {
      throw new BadRequestException('This staff invitation is invalid, expired, or no longer active.');
    }
    const passwordHash = await hash(input.password, 12);
    await this.prisma.$transaction(async (transaction) => {
      const acceptedAt = new Date();
      const current = await transaction.staffInvitation.findFirst({
        where: {
          id: invitation.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: acceptedAt },
          staff: { status: StaffStatus.ACTIVE },
        },
        select: {
          clinicId: true,
          staffId: true,
          staff: { select: { loginUserId: true } },
        },
      });
      if (!current?.staff.loginUserId) {
        throw new BadRequestException('This staff invitation is invalid, expired, or no longer active.');
      }
      const claimed = await transaction.staffInvitation.updateMany({
        where: {
          id: invitation.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: acceptedAt },
        },
        data: { acceptedAt },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('This staff invitation is invalid, expired, or has already been used.');
      }
      await transaction.user.update({
        where: { id: current.staff.loginUserId },
        data: { passwordHash, active: true },
      });
      await writeAuditLog(transaction, {
        clinicId: current.clinicId,
        userId: current.staff.loginUserId,
        action: 'STAFF_INVITATION_ACCEPTED',
        resource: 'staff-profile',
        resourceId: current.staffId,
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { accepted: true };
  }

  async archiveMember(user: AuthenticatedUser, clinicId: string, id: string) {
    return this.updateMember(user, clinicId, id, { status: StaffStatus.INACTIVE });
  }

  private async clinicDate(clinicId: string, requestedDate?: string): Promise<Date> {
    if (requestedDate) return dateOnly(requestedDate, 'Date');
    const [clinic] = await this.prisma.$queryRaw<Array<{ timezone: string }>>`
      SELECT "timezone" FROM "Clinic" WHERE "id" = ${clinicId}::uuid LIMIT 1
    `;
    if (!clinic) throw new NotFoundException('Clinic not found.');
    let localDate: string;
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: clinic.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date());
      const dateParts = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
      localDate = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
    } catch {
      throw new BadRequestException('The clinic timezone is invalid. Update clinic settings before recording attendance.');
    }
    return dateOnly(localDate, 'Clinic date');
  }

  private async clinicTimezone(clinicId: string): Promise<string> {
    const [clinic] = await this.prisma.$queryRaw<Array<{ timezone: string }>>`
      SELECT "timezone" FROM "Clinic" WHERE "id" = ${clinicId}::uuid LIMIT 1
    `;
    if (!clinic) throw new NotFoundException('Clinic not found.');
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: clinic.timezone });
    } catch {
      throw new BadRequestException('The clinic timezone is invalid. Update clinic settings before recording attendance.');
    }
    return clinic.timezone;
  }

  async listAttendance(clinicId: string, requestedDate?: string, user?: AuthenticatedUser) {
    const date = await this.clinicDate(clinicId, requestedDate);
    const canViewTeamAttendance = !user || await this.hasPermission(user, 'team_staff', 'view');
    const staffWhere: Prisma.StaffProfileWhereInput = {
      clinicId,
      status: StaffStatus.ACTIVE,
      ...(user && !canViewTeamAttendance ? { loginUserId: user.sub } : {}),
    };
    const [staff, records, approvedLeaves, pendingLeaveRequests, timezone] = await Promise.all([
      this.prisma.staffProfile.findMany({
        where: staffWhere,
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          department: true,
          role: { select: { name: true } },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
      this.prisma.staffAttendance.findMany({
        where: {
          clinicId,
          attendanceDate: date,
          ...(user && !canViewTeamAttendance ? { staff: { loginUserId: user.sub } } : {}),
        },
        include: { staff: { select: { employeeId: true, firstName: true, lastName: true, department: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.staffLeaveRequest.findMany({
        where: {
          clinicId,
          status: StaffLeaveStatus.APPROVED,
          startDate: { lte: date },
          endDate: { gte: date },
          ...(user && !canViewTeamAttendance ? { staff: { loginUserId: user.sub } } : {}),
        },
        select: { staffId: true },
      }),
      this.prisma.staffLeaveRequest.count({
        where: {
          clinicId,
          status: StaffLeaveStatus.PENDING,
          ...(user && !canViewTeamAttendance ? { staff: { loginUserId: user.sub } } : {}),
        },
      }),
      this.clinicTimezone(clinicId),
    ]);
    const timeInClinicTimezone = (value: Date | null) => value
      ? new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(value)
      : null;
    const recordMap = new Map(records.map((record) => [record.staffId, record]));
    const leaveStaffIds = new Set(approvedLeaves.map((leave) => leave.staffId));
    const items = staff.map((member) => {
      const record = recordMap.get(member.id);
      return {
        staffId: member.id,
        employeeId: member.employeeId,
        name: `${member.firstName} ${member.lastName}`.trim(),
        department: member.department,
        role: member.role.name,
        status: record?.status ?? (leaveStaffIds.has(member.id) ? StaffAttendanceStatus.ON_LEAVE : StaffAttendanceStatus.ABSENT),
        checkInAt: record?.checkInAt ?? null,
        checkOutAt: record?.checkOutAt ?? null,
        checkInTime: timeInClinicTimezone(record?.checkInAt ?? null),
        checkOutTime: timeInClinicTimezone(record?.checkOutAt ?? null),
        workingMinutes: record?.checkInAt && record?.checkOutAt
          ? Math.max(0, Math.round((record.checkOutAt.getTime() - record.checkInAt.getTime()) / 60000))
          : null,
        notes: record?.notes ?? null,
      };
    });
    const count = (status: StaffAttendanceStatus) => items.filter((item) => item.status === status).length;
    return {
      date: date.toISOString().slice(0, 10),
      summary: {
        totalStaff: staff.length,
        activeStaff: staff.length,
        present: count(StaffAttendanceStatus.PRESENT) + count(StaffAttendanceStatus.LATE) + count(StaffAttendanceStatus.HALF_DAY),
        absent: count(StaffAttendanceStatus.ABSENT),
        onLeave: count(StaffAttendanceStatus.ON_LEAVE),
        pendingLeaveRequests,
      },
      items,
    };
  }

  async saveAttendance(user: AuthenticatedUser, input: BulkStaffAttendanceDto) {
    if (!await this.hasPermission(user, 'team_staff', 'edit')) {
      throw new ForbiddenException('You do not have permission to save team attendance.');
    }
    const date = dateOnly(input.date, 'Date');
    const today = await this.clinicDate(user.clinicId);
    if (date > today) throw new BadRequestException('Attendance cannot be saved for a future date.');
    const staffIds = input.items.map((item) => item.staffId);
    if (new Set(staffIds).size !== staffIds.length) {
      throw new BadRequestException('Each staff member can appear only once in an attendance save.');
    }
    const timezone = await this.clinicTimezone(user.clinicId);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const [staff, approvedLeaves] = await Promise.all([
          transaction.staffProfile.findMany({
            where: { clinicId: user.clinicId, id: { in: staffIds }, status: StaffStatus.ACTIVE },
            select: { id: true },
          }),
          transaction.staffLeaveRequest.findMany({
            where: {
              clinicId: user.clinicId,
              staffId: { in: staffIds },
              status: StaffLeaveStatus.APPROVED,
              ...dateRangeOverlap(date, date),
            },
            select: { staffId: true },
          }),
        ]);
        if (staff.length !== staffIds.length) {
          throw new NotFoundException('One or more active staff members were not found in this clinic.');
        }
        const leaveStaffIds = new Set(approvedLeaves.map((leave) => leave.staffId));
        for (const item of input.items) {
          const isOnApprovedLeave = leaveStaffIds.has(item.staffId);
          if (isOnApprovedLeave && item.status !== StaffAttendanceStatus.ON_LEAVE) {
            throw new ConflictException('Staff with approved leave must remain marked On Leave for that date.');
          }
          if (item.status === StaffAttendanceStatus.ON_LEAVE && !isOnApprovedLeave) {
            throw new BadRequestException('Mark staff On Leave only when an approved leave request covers the date.');
          }
          const checkInAt = item.checkInTime ? clinicLocalTimeToUtc(date, item.checkInTime, timezone) : null;
          const checkOutAt = item.checkOutTime ? clinicLocalTimeToUtc(date, item.checkOutTime, timezone) : null;
          if (checkOutAt && !checkInAt) throw new BadRequestException('Check-in time is required when a check-out time is entered.');
          if (checkInAt && checkOutAt && checkOutAt <= checkInAt) {
            throw new BadRequestException('Check-out time must be after check-in time.');
          }
          if (
            (item.status === StaffAttendanceStatus.ABSENT || item.status === StaffAttendanceStatus.ON_LEAVE)
            && (checkInAt || checkOutAt)
          ) {
            throw new BadRequestException('Absent and On Leave attendance cannot include check-in or check-out times.');
          }
          await transaction.staffAttendance.upsert({
            where: {
              clinicId_staffId_attendanceDate: {
                clinicId: user.clinicId,
                staffId: item.staffId,
                attendanceDate: date,
              },
            },
            create: {
              clinicId: user.clinicId,
              staffId: item.staffId,
              attendanceDate: date,
              status: item.status,
              checkInAt,
              checkOutAt,
              notes: item.notes?.trim() || null,
              recordedById: user.sub,
            },
            update: {
              status: item.status,
              checkInAt,
              checkOutAt,
              notes: item.notes?.trim() || null,
              recordedById: user.sub,
            },
          });
        }
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'STAFF_ATTENDANCE_SAVED',
          resource: 'staff-attendance',
          metadata: { date: input.date, staffCount: input.items.length },
        });
        return { date: input.date, savedCount: input.items.length };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      this.throwOnTransactionConflict(error, 'Attendance changed concurrently. Refresh and retry.');
    }
  }

  private async requireAttendanceTarget(
    user: AuthenticatedUser,
    clinicId: string,
    staffId: string,
  ) {
    const profile = await this.prisma.staffProfile.findFirst({
      where: { id: staffId, clinicId, status: StaffStatus.ACTIVE },
      select: { id: true },
    });
    if (!profile) throw new NotFoundException('Active staff member not found.');
    if (!this.isManager(user)) {
      const own = await this.prisma.staffProfile.findFirst({
        where: { clinicId, loginUserId: user.sub, id: staffId },
        select: { id: true },
      });
      if (!own) throw new ForbiddenException('You can only manage your own attendance.');
    }
    return profile;
  }

  async checkIn(user: AuthenticatedUser, staffId: string) {
    await this.requireAttendanceTarget(user, user.clinicId, staffId);
    const date = await this.clinicDate(user.clinicId);
    const now = new Date();
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const approvedLeave = await transaction.staffLeaveRequest.findFirst({
          where: {
            clinicId: user.clinicId,
            staffId,
            status: StaffLeaveStatus.APPROVED,
            ...dateRangeOverlap(date, date),
          },
          select: { id: true },
        });
        if (approvedLeave) throw new ConflictException('This staff member is on approved leave today.');
        const existing = await transaction.staffAttendance.findUnique({
          where: { clinicId_staffId_attendanceDate: { clinicId: user.clinicId, staffId, attendanceDate: date } },
        });
        if (existing?.checkInAt) throw new ConflictException('Attendance has already been checked in today.');
        if (existing?.status === StaffAttendanceStatus.ON_LEAVE) {
          throw new ConflictException('Attendance is marked as leave for today.');
        }
        const record = existing
          ? await transaction.staffAttendance.update({
              where: { id: existing.id },
              data: {
                checkInAt: now,
                recordedById: user.sub,
                status: existing.status === StaffAttendanceStatus.ABSENT ? StaffAttendanceStatus.PRESENT : existing.status,
              },
            })
          : await transaction.staffAttendance.create({
              data: {
                clinicId: user.clinicId,
                staffId,
                attendanceDate: date,
                status: StaffAttendanceStatus.PRESENT,
                checkInAt: now,
                recordedById: user.sub,
              },
            });
        await writeAuditLog(transaction, {
          clinicId: user.clinicId,
          userId: user.sub,
          action: 'STAFF_ATTENDANCE_CHECKED_IN',
          resource: 'staff-attendance',
          resourceId: record.id,
          metadata: { staffId, date: date.toISOString().slice(0, 10) },
        });
        return record;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      this.throwOnTransactionConflict(error, 'Attendance changed concurrently. Refresh and retry.');
    }
  }

  async checkOut(user: AuthenticatedUser, staffId: string) {
    await this.requireAttendanceTarget(user, user.clinicId, staffId);
    const date = await this.clinicDate(user.clinicId);
    const record = await this.prisma.staffAttendance.findUnique({
      where: { clinicId_staffId_attendanceDate: { clinicId: user.clinicId, staffId, attendanceDate: date } },
    });
    if (!record?.checkInAt) throw new ConflictException('Check in before checking out.');
    if (record.checkOutAt) throw new ConflictException('Attendance has already been checked out today.');
    const now = new Date();
    if (now <= record.checkInAt) throw new BadRequestException('Check-out time must be after check-in time.');
    return this.prisma.$transaction(async (transaction) => {
      const changed = await transaction.staffAttendance.updateMany({
        where: { id: record.id, checkOutAt: null },
        data: { checkOutAt: now },
      });
      if (changed.count !== 1) throw new ConflictException('Attendance has already been checked out today.');
      const updated = await transaction.staffAttendance.findUniqueOrThrow({ where: { id: record.id } });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'STAFF_ATTENDANCE_CHECKED_OUT',
        resource: 'staff-attendance',
        resourceId: record.id,
        metadata: { staffId, date: date.toISOString().slice(0, 10) },
      });
      return updated;
    });
  }

  async correctAttendance(
    user: AuthenticatedUser,
    clinicId: string,
    staffId: string,
    requestedDate: string,
    input: StaffAttendanceCorrectionDto,
  ) {
    const date = dateOnly(requestedDate, 'Date');
    const today = await this.clinicDate(clinicId);
    if (date > today) throw new BadRequestException('Attendance cannot be corrected for a future date.');
    const staff = await this.prisma.staffProfile.findFirst({
      where: { id: staffId, clinicId },
      select: { id: true },
    });
    if (!staff) throw new NotFoundException('Staff member not found.');
    try {
      return await this.prisma.$transaction(async (transaction) => {
      const approvedLeave = await transaction.staffLeaveRequest.findFirst({
          where: { clinicId, staffId, status: StaffLeaveStatus.APPROVED, ...dateRangeOverlap(date, date) },
          select: { id: true },
        });
      if (approvedLeave && input.status !== StaffAttendanceStatus.ON_LEAVE) {
        throw new ConflictException('Staff with approved leave must remain marked On Leave for that date.');
      }
      if (input.status === StaffAttendanceStatus.ON_LEAVE && !approvedLeave) {
        throw new BadRequestException('Mark on leave only when an approved leave request covers this date.');
      }
      const existing = await transaction.staffAttendance.findUnique({
        where: { clinicId_staffId_attendanceDate: { clinicId, staffId, attendanceDate: date } },
      });
      if (
        existing
        && (existing.checkInAt || existing.checkOutAt)
        && (input.status === StaffAttendanceStatus.ABSENT || input.status === StaffAttendanceStatus.ON_LEAVE)
      ) {
        throw new ConflictException('Attendance with recorded check-in/out times cannot be marked absent or on leave.');
      }
      const record = existing
        ? await transaction.staffAttendance.update({
            where: { id: existing.id },
            data: { status: input.status, notes: input.notes?.trim() || null, recordedById: user.sub },
          })
        : await transaction.staffAttendance.create({
            data: {
              clinicId,
              staffId,
              attendanceDate: date,
              status: input.status,
              notes: input.notes?.trim() || null,
              recordedById: user.sub,
            },
          });
      await writeAuditLog(transaction, {
        clinicId,
        userId: user.sub,
        action: 'STAFF_ATTENDANCE_CORRECTED',
        resource: 'staff-attendance',
        resourceId: record.id,
        metadata: { staffId, date: requestedDate, status: input.status },
      });
        return record;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      this.throwOnTransactionConflict(error, 'Attendance changed concurrently. Refresh and retry.');
    }
  }

  async listLeaveRequests(clinicId: string, query: StaffDateQueryDto, user?: AuthenticatedUser) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 30;
    const from = query.from ? dateOnly(query.from, 'From date') : undefined;
    const to = query.to ? dateOnly(query.to, 'To date') : undefined;
    if (from && to && to < from) throw new BadRequestException('End date must be on or after the start date.');
    const where: Prisma.StaffLeaveRequestWhereInput = {
      clinicId,
      ...(query.staffId ? { staffId: query.staffId } : {}),
      ...(from || to
        ? {
            ...(dateRangeOverlap(from ?? new Date('0001-01-01T00:00:00.000Z'), to ?? new Date('9999-12-31T00:00:00.000Z'))),
          }
        : {}),
      ...(user && !this.isManager(user)
        ? { staff: { loginUserId: user.sub } }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.staffLeaveRequest.findMany({
        where,
        select: {
          id: true,
          leaveType: true,
          startDate: true,
          endDate: true,
          numberOfDays: true,
          reason: true,
          supportingDocumentName: true,
          supportingDocumentType: true,
          status: true,
          rejectionRemarks: true,
          reviewedAt: true,
          createdAt: true,
          staff: { select: { id: true, employeeId: true, firstName: true, lastName: true, department: true } },
          createdBy: { select: { email: true } },
          reviewedBy: { select: { email: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.staffLeaveRequest.count({ where }),
    ]);
    return { items, page, limit, total, pages: Math.ceil(total / limit) };
  }

  async createLeaveRequest(user: AuthenticatedUser, input: CreateStaffLeaveDto) {
    const staff = input.staffId && this.isManager(user)
      ? await this.prisma.staffProfile.findFirst({ where: { id: input.staffId, clinicId: user.clinicId } })
      : await this.prisma.staffProfile.findFirst({ where: { clinicId: user.clinicId, loginUserId: user.sub } });
    if (!staff) throw new ForbiddenException('A linked staff profile is required to request leave.');
    if (input.staffId && !this.isManager(user) && input.staffId !== staff.id) {
      throw new ForbiddenException('You can only request leave for your own staff profile.');
    }
    const startDate = dateOnly(input.startDate, 'Start date');
    const endDate = dateOnly(input.endDate, 'End date');
    if (endDate < startDate) throw new BadRequestException('End date must be on or after the start date.');
    const numberOfDays = Math.floor((endDate.getTime() - startDate.getTime()) / 86400000) + 1;
    if (numberOfDays > 365) throw new BadRequestException('A single leave request cannot exceed 365 days.');
    if (input.supportingDocumentData) {
      validateStaffDataUrl(input.supportingDocumentData, ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], 2 * 1024 * 1024, 'Supporting document');
      if (!input.supportingDocumentName || !input.supportingDocumentType) {
        throw new BadRequestException('Provide the supporting document name and type.');
      }
      const mimeType = /^data:([^;]+);base64,/.exec(input.supportingDocumentData)?.[1];
      if (mimeType !== input.supportingDocumentType) {
        throw new BadRequestException('The supporting document type does not match the uploaded file.');
      }
    }
    return this.prisma.$transaction(async (transaction) => {
      const overlap = await transaction.staffLeaveRequest.findFirst({
        where: {
          clinicId: user.clinicId,
          staffId: staff.id,
          status: { in: ACTIVE_LEAVE_STATUSES },
          ...dateRangeOverlap(startDate, endDate),
        },
        select: { id: true },
      });
      if (overlap) throw new ConflictException('This request overlaps an existing pending or approved leave.');
      const request = await transaction.staffLeaveRequest.create({
        data: {
          clinicId: user.clinicId,
          staffId: staff.id,
          leaveType: input.leaveType,
          startDate,
          endDate,
          numberOfDays,
          reason: input.reason.trim(),
          supportingDocumentName: input.supportingDocumentName ?? null,
          supportingDocumentType: input.supportingDocumentType ?? null,
          supportingDocumentData: input.supportingDocumentData ?? null,
          createdById: user.sub,
        },
        select: {
          id: true,
          leaveType: true,
          startDate: true,
          endDate: true,
          numberOfDays: true,
          reason: true,
          status: true,
          createdAt: true,
        },
      });
      await writeAuditLog(transaction, {
        clinicId: user.clinicId,
        userId: user.sub,
        action: 'STAFF_LEAVE_REQUESTED',
        resource: 'staff-leave',
        resourceId: request.id,
        metadata: { staffId: staff.id, startDate: input.startDate, endDate: input.endDate },
      });
      return request;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async reviewLeaveRequest(
    user: AuthenticatedUser,
    clinicId: string,
    id: string,
    input: ReviewStaffLeaveDto,
  ) {
    if (input.status !== StaffLeaveStatus.APPROVED && input.status !== StaffLeaveStatus.REJECTED) {
      throw new BadRequestException('Leave can only be approved or rejected.');
    }
    if (input.status === StaffLeaveStatus.REJECTED && !input.rejectionRemarks?.trim()) {
      throw new BadRequestException('Enter a reason when rejecting a leave request.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const request = await transaction.staffLeaveRequest.findFirst({
        where: { id, clinicId },
      });
      if (!request) throw new NotFoundException('Leave request not found.');
      if (request.status !== StaffLeaveStatus.PENDING) {
        throw new ConflictException('Only pending leave requests can be reviewed.');
      }
      if (input.status === StaffLeaveStatus.APPROVED) {
        const overlap = await transaction.staffLeaveRequest.findFirst({
          where: {
            clinicId,
            staffId: request.staffId,
            id: { not: id },
            status: StaffLeaveStatus.APPROVED,
            ...dateRangeOverlap(request.startDate, request.endDate),
          },
          select: { id: true },
        });
        if (overlap) throw new ConflictException('This approval overlaps another approved leave request.');
      }
      if (input.status === StaffLeaveStatus.APPROVED) {
        for (
          let attendanceDate = new Date(request.startDate);
          attendanceDate <= request.endDate;
          attendanceDate.setUTCDate(attendanceDate.getUTCDate() + 1)
        ) {
          const existingAttendance = await transaction.staffAttendance.findUnique({
            where: {
              clinicId_staffId_attendanceDate: {
                clinicId,
                staffId: request.staffId,
                attendanceDate: new Date(attendanceDate),
              },
            },
            select: { id: true, checkInAt: true, checkOutAt: true, notes: true },
          });
          if (existingAttendance?.checkInAt || existingAttendance?.checkOutAt) {
            throw new ConflictException('Leave cannot be approved over attendance with recorded work times.');
          }
          await transaction.staffAttendance.upsert({
            where: {
              clinicId_staffId_attendanceDate: {
                clinicId,
                staffId: request.staffId,
                attendanceDate: new Date(attendanceDate),
              },
            },
            create: {
              clinicId,
              staffId: request.staffId,
              attendanceDate: new Date(attendanceDate),
              status: StaffAttendanceStatus.ON_LEAVE,
              recordedById: user.sub,
            },
            update: {
              status: StaffAttendanceStatus.ON_LEAVE,
              notes: existingAttendance?.notes ?? null,
              recordedById: user.sub,
            },
          });
        }
      }
      const updated = await transaction.staffLeaveRequest.update({
        where: { id },
        data: {
          status: input.status,
          rejectionRemarks: input.status === StaffLeaveStatus.REJECTED ? input.rejectionRemarks!.trim() : null,
          reviewedById: user.sub,
          reviewedAt: new Date(),
        },
      });
      await writeAuditLog(transaction, {
        clinicId,
        userId: user.sub,
        action: input.status === StaffLeaveStatus.APPROVED ? 'STAFF_LEAVE_APPROVED' : 'STAFF_LEAVE_REJECTED',
        resource: 'staff-leave',
        resourceId: id,
        metadata: { staffId: request.staffId, startDate: request.startDate.toISOString().slice(0, 10), endDate: request.endDate.toISOString().slice(0, 10) },
      });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async cancelLeaveRequest(user: AuthenticatedUser, clinicId: string, id: string) {
    return this.prisma.$transaction(async (transaction) => {
      const request = await transaction.staffLeaveRequest.findFirst({
        where: { id, clinicId, staff: { loginUserId: user.sub } },
      });
      if (!request) throw new NotFoundException('Leave request not found.');
      if (request.status !== StaffLeaveStatus.PENDING) {
        throw new ConflictException('Only pending leave requests can be cancelled.');
      }
      const updated = await transaction.staffLeaveRequest.update({
        where: { id },
        data: { status: StaffLeaveStatus.CANCELLED },
      });
      await writeAuditLog(transaction, {
        clinicId,
        userId: user.sub,
        action: 'STAFF_LEAVE_CANCELLED',
        resource: 'staff-leave',
        resourceId: id,
      });
      return updated;
    });
  }

  async getLeaveDocument(user: AuthenticatedUser, clinicId: string, id: string) {
    const leave = await this.prisma.staffLeaveRequest.findFirst({
      where: {
        id,
        clinicId,
        ...(this.isManager(user) ? {} : { staff: { loginUserId: user.sub } }),
      },
      select: {
        supportingDocumentName: true,
        supportingDocumentType: true,
        supportingDocumentData: true,
      },
    });
    if (!leave) throw new NotFoundException('Leave request not found.');
    if (!leave.supportingDocumentData) throw new NotFoundException('No supporting document was attached.');
    return leave;
  }

  async listActivity(clinicId: string, query: StaffDateQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const staff = query.staffId
      ? await this.prisma.staffProfile.findFirst({
          where: { id: query.staffId, clinicId },
          select: { loginUserId: true },
        })
      : null;
    if (query.staffId && !staff) throw new NotFoundException('Staff member not found.');
    const from = query.from ? dateOnly(query.from, 'From date') : undefined;
    const to = query.to ? dateOnly(query.to, 'To date') : undefined;
    if (from && to && to < from) throw new BadRequestException('End date must be on or after the start date.');
    const where: Prisma.AuditLogWhereInput = {
      clinicId,
      OR: [
        { action: { startsWith: 'STAFF_' } },
        { action: 'AUTH_LOGIN' },
      ],
      ...(staff ? { userId: staff.loginUserId ?? '__no_login__' } : {}),
      ...(query.module ? { resource: { contains: query.module, mode: 'insensitive' } } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lt: new Date(to.getTime() + 86400000) } : {}),
            },
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: {
          user: {
            select: {
              email: true,
              role: true,
              staffProfile: { select: { employeeId: true, firstName: true, lastName: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return {
      items: items.map((item) => ({
        id: item.id,
        staffName: item.user?.staffProfile
          ? `${item.user.staffProfile.firstName} ${item.user.staffProfile.lastName}`.trim()
          : item.user?.email ?? 'System',
        employeeId: item.user?.staffProfile?.employeeId ?? null,
        actorRole: item.user?.role ?? null,
        activity: item.action,
        module: item.resource,
        occurredAt: item.createdAt,
      })),
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    };
  }
}
