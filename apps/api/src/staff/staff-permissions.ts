import { UserRole } from '@prisma/client';

export const STAFF_ACTIONS = ['view', 'create', 'edit', 'delete', 'manage'] as const;
export type StaffPermissionAction = (typeof STAFF_ACTIONS)[number];

export const STAFF_MODULES = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'team_staff', label: 'Team & Staff' },
  { key: 'staff_self_service', label: 'My Attendance & Leave' },
  { key: 'patient_management', label: 'Patient Management' },
  { key: 'patient_registration', label: 'Patient Registration' },
  { key: 'front_desk', label: 'Front Desk' },
  { key: 'queue_management', label: 'Queue Management' },
  { key: 'doctor_workspace', label: 'Doctor Workspace' },
  { key: 'nurse_workspace', label: 'Nurse Workspace' },
  { key: 'vitals', label: 'Vitals' },
  { key: 'prescription', label: 'Prescription' },
  { key: 'medication_dispensing', label: 'Medication Dispensing' },
  { key: 'pharmacy', label: 'Pharmacy' },
  { key: 'medicine_stock', label: 'Medicine Stock' },
  { key: 'laboratory', label: 'Laboratory' },
  { key: 'billing', label: 'Billing' },
  { key: 'finance', label: 'Finance' },
  { key: 'reports', label: 'Reports' },
  { key: 'settings', label: 'Settings' },
] as const;

export type StaffModuleKey = (typeof STAFF_MODULES)[number]['key'];

const grant = (moduleKey: StaffModuleKey, ...actions: StaffPermissionAction[]) =>
  actions.map((actionKey) => `${moduleKey}:${actionKey}`);
const selfServiceGrants = grant('staff_self_service', 'view', 'create', 'edit', 'manage');

export const BUILT_IN_STAFF_ROLES = [
  {
    key: UserRole.CLINIC_ADMIN,
    name: 'Clinic Admin',
    systemRole: UserRole.CLINIC_ADMIN,
    grants: STAFF_MODULES.flatMap(({ key }) => grant(key, ...STAFF_ACTIONS)),
  },
  {
    key: UserRole.DOCTOR,
    name: 'Doctor',
    systemRole: UserRole.DOCTOR,
    grants: [
      ...grant('dashboard', 'view'),
      ...selfServiceGrants,
      ...grant('patient_management', 'view', 'create', 'edit'),
      ...grant('front_desk', 'view'),
      ...grant('queue_management', 'view', 'manage'),
      ...grant('doctor_workspace', 'view', 'manage'),
      ...grant('vitals', 'view'),
      ...grant('prescription', 'view', 'create', 'edit'),
      ...grant('laboratory', 'view', 'create'),
    ],
  },
  {
    key: UserRole.NURSE,
    name: 'Front Office + Nurse',
    systemRole: UserRole.NURSE,
    grants: [
      ...grant('dashboard', 'view'),
      ...selfServiceGrants,
      ...grant('patient_registration', 'view', 'create', 'edit'),
      ...grant('patient_management', 'view'),
      ...grant('front_desk', 'view', 'manage'),
      ...grant('queue_management', 'view', 'manage'),
      ...grant('nurse_workspace', 'view', 'manage'),
      ...grant('vitals', 'view', 'create', 'edit'),
      ...grant('prescription', 'view'),
      ...grant('medication_dispensing', 'view', 'manage'),
      ...grant('medicine_stock', ...STAFF_ACTIONS),
      ...grant('pharmacy', ...STAFF_ACTIONS),
      ...grant('billing', ...STAFF_ACTIONS),
    ],
  },
] as const;

export function defaultRolePermission(roleKey: string, moduleKey: string, actionKey: string): boolean {
  const canonicalRoleKey = roleKey === UserRole.RECEPTIONIST ? UserRole.NURSE : roleKey;
  const role = BUILT_IN_STAFF_ROLES.find((candidate) => candidate.key === canonicalRoleKey);
  return Boolean(role?.grants.includes(`${moduleKey}:${actionKey}`));
}

export function isNurseRestrictedPermission(moduleKey: string, actionKey: string): boolean {
  return moduleKey === 'finance';
}

export function isStaffModuleKey(value: string): value is StaffModuleKey {
  return STAFF_MODULES.some((module) => module.key === value);
}

export function isStaffAction(value: string): value is StaffPermissionAction {
  return STAFF_ACTIONS.includes(value as StaffPermissionAction);
}
