import { expect, test, type Page, type Route } from '@playwright/test';

async function mockUnauthenticatedClinicApi(page: Page) {
  await page.route('**/api/**', async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/health')) {
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) });
      return;
    }
    if (url.pathname.endsWith('/health/ready')) {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ status: 'ok', database: 'connected' }),
      });
      return;
    }
    if (url.pathname.endsWith('/auth/refresh')) {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'No refresh session.' }),
      });
      return;
    }
    if (url.pathname.endsWith('/auth/setup/status')) {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ setupRequired: false }),
      });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Not found' }),
    });
  });
}

type TestPatient = {
  id: string;
  patientCode: string;
  fullName: string;
  mobile: string;
  gender: string;
  status: string;
  createdAt: string;
};

type TestClinicFormOption = {
  id: string;
  category: string;
  value: string;
  label: string;
  active: boolean;
  sortOrder: number;
};

async function mockAuthenticatedClinicApi(
  page: Page,
  role: 'CLINIC_ADMIN' | 'NURSE' | 'DOCTOR' = 'CLINIC_ADMIN',
  failPermissionLoad = false,
) {
  await page.addInitScript(() => {
    const initializeTestPage = () => {
      if (!document.documentElement) return;
      Object.defineProperty(document.documentElement, 'requestFullscreen', {
        configurable: true,
        value: () => Promise.resolve(),
      });
      const accessCode = document.querySelector<HTMLInputElement>('#cskLoginGateForm [name="accessCode"]');
      if (accessCode) accessCode.value = '123456';
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initializeTestPage, { once: true });
    } else {
      initializeTestPage();
    }
  });
  let releasePermissionRefresh = () => {};
  let markPermissionRefreshStarted = () => {};
  const permissionRefreshStarted = new Promise<void>((resolve) => {
    markPermissionRefreshStarted = resolve;
  });
  const permissionRefreshGate = new Promise<void>((resolve) => {
    releasePermissionRefresh = resolve;
  });
  const user = {
    id: '00000000-0000-4000-8000-000000000001',
    clinicId: '00000000-0000-4000-8000-000000000002',
    email: role === 'NURSE'
      ? 'e2e-nurse@example.test'
      : role === 'DOCTOR' ? 'e2e-doctor@example.test' : 'e2e-admin@example.test',
    role,
    roles: [role],
  };
  const nursePatient: TestPatient = {
    id: '00000000-0000-4000-8000-000000000003',
    patientCode: 'E2E-NURSE-0001',
    fullName: 'Nurse Workflow Patient',
    mobile: '9876543210',
    gender: 'FEMALE',
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
  };
  const nurseQueueEntry = {
    id: '00000000-0000-4000-8000-000000000004',
    patientId: nursePatient.id,
    patient: {
      id: nursePatient.id,
      fullName: nursePatient.fullName,
      patientCode: nursePatient.patientCode,
      gender: nursePatient.gender,
      createdAt: nursePatient.createdAt,
    },
    doctor: { id: '00000000-0000-4000-8000-000000000005', email: 'doctor@example.test' },
    tokenNumber: 1,
    queueDate: new Date().toISOString(),
    status: 'WAITING',
    priority: 'NORMAL',
    reason: 'E2E nurse workflow',
    encounterType: 'OPD',
  };
  const state: {
    authenticated: boolean;
    loginRequests: number;
    loginAccessCodes: Array<string | undefined>;
    permissionReads: number;
    staffReadStartedAt: number[];
    staffReadCompleted: number;
    patientListReads: number;
    patientCreatePayload: { fullName: string; mobile: string; gender: string } | null;
    checkInPayload: Record<string, unknown> | null;
    nurseIntakePayload: Record<string, unknown> | null;
    patients: TestPatient[];
    doctors: Array<{ id: string; email: string }>;
    notifications: Array<{
      id: string;
      title: string;
      message: string;
      status: string;
      resourceType: string;
      resourceId: string;
    }>;
    notificationReads: string[];
    clinicFormOptions: TestClinicFormOption[];
    blockPermissionRead: boolean;
    permissionRefreshStarted: Promise<void>;
    releasePermissionRefresh: () => void;
  } = {
    authenticated: false,
    loginRequests: 0,
    loginAccessCodes: [],
    permissionReads: 0,
    staffReadStartedAt: [],
    staffReadCompleted: 0,
    patientListReads: 0,
    patientCreatePayload: null,
    checkInPayload: null,
    nurseIntakePayload: null,
    patients: role === 'NURSE' ? [nursePatient] : [],
    doctors: [{ id: '00000000-0000-4000-8000-000000000005', email: 'doctor@example.test' }],
    notifications: [],
    notificationReads: [],
    clinicFormOptions: [
      { id: 'option-penicillin', category: 'allergies', value: 'Penicillin', label: 'Penicillin', active: true, sortOrder: 0 },
      { id: 'option-latex', category: 'allergies', value: 'Latex', label: 'Latex', active: true, sortOrder: 1 },
      { id: 'option-frequency', category: 'prescriptionFrequencies', value: '1-0-1', label: 'Morning + Night', active: true, sortOrder: 0 },
    ],
    blockPermissionRead: false,
    permissionRefreshStarted,
    releasePermissionRefresh: () => releasePermissionRefresh(),
  };

  await page.route('**/api/**', async (route: Route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, '');
    const method = route.request().method();
    const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
      route.fulfill({
        status,
        headers,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (path === '/health') return json({ status: 'ok', database: 'unknown' });
    if (path === '/health/ready') return json({ status: 'ok', database: 'connected' });
    if (path === '/auth/setup/status') return json({ setupRequired: false });
    if (path === '/auth/refresh') {
      if (!state.authenticated) return json({ message: 'No refresh session.' }, 401);
      return json(
        { accessToken: 'e2e-access-token', user },
        200,
        { 'set-cookie': 'csk_refresh=e2e-refresh-token; Path=/api/auth; HttpOnly; SameSite=Lax' },
      );
    }
    if (path === '/auth/session') return json({ authenticated: true, user });
    if (path === '/auth/login' && method === 'POST') {
      state.loginRequests += 1;
      const requestBody = route.request().postDataJSON() as { accessCode?: string };
      state.loginAccessCodes.push(requestBody.accessCode);
      state.authenticated = true;
      return json(
        { accessToken: 'e2e-access-token', user },
        200,
        { 'set-cookie': 'csk_refresh=e2e-refresh-token; Path=/api/auth; HttpOnly; SameSite=Lax' },
      );
    }
    if (path === '/auth/logout' && method === 'POST') {
      state.authenticated = false;
      return json({ loggedOut: true });
    }
    if (path === '/staff/permissions/me') {
      state.permissionReads += 1;
      if (state.blockPermissionRead) {
        state.blockPermissionRead = false;
        markPermissionRefreshStarted();
        await permissionRefreshGate;
      }
      if (failPermissionLoad) return json({ message: 'Permission data unavailable.' }, 503);
      return json({
        permissions: role === 'NURSE'
          ? [
              { moduleKey: 'dashboard', actionKey: 'view', enabled: true },
              { moduleKey: 'patient_management', actionKey: 'view', enabled: true },
              { moduleKey: 'patient_registration', actionKey: 'edit', enabled: true },
              { moduleKey: 'patient_registration', actionKey: 'create', enabled: true },
              { moduleKey: 'front_desk', actionKey: 'view', enabled: true },
              { moduleKey: 'queue_management', actionKey: 'manage', enabled: true },
              { moduleKey: 'nurse_workspace', actionKey: 'manage', enabled: true },
              { moduleKey: 'vitals', actionKey: 'edit', enabled: true },
              { moduleKey: 'prescription', actionKey: 'view', enabled: true },
              { moduleKey: 'medication_dispensing', actionKey: 'manage', enabled: true },
              { moduleKey: 'medicine_stock', actionKey: 'manage', enabled: true },
              { moduleKey: 'pharmacy', actionKey: 'manage', enabled: true },
              { moduleKey: 'billing', actionKey: 'manage', enabled: true },
            ]
          : role === 'DOCTOR'
            ? [
                { moduleKey: 'dashboard', actionKey: 'view', enabled: true },
                { moduleKey: 'doctor_workspace', actionKey: 'view', enabled: true },
                { moduleKey: 'prescription', actionKey: 'create', enabled: true },
                { moduleKey: 'patient_management', actionKey: 'view', enabled: true },
                { moduleKey: 'vitals', actionKey: 'view', enabled: true },
              ]
            : [
              { moduleKey: 'patient_management', actionKey: 'manage', enabled: true },
              { moduleKey: 'patient_registration', actionKey: 'manage', enabled: true },
                { moduleKey: 'dashboard', actionKey: 'view', enabled: true },
                { moduleKey: 'doctor_workspace', actionKey: 'view', enabled: true },
                { moduleKey: 'nurse_workspace', actionKey: 'view', enabled: true },
                { moduleKey: 'front_desk', actionKey: 'view', enabled: true },
                { moduleKey: 'pharmacy', actionKey: 'manage', enabled: true },
                { moduleKey: 'medicine_stock', actionKey: 'manage', enabled: true },
                { moduleKey: 'team_staff', actionKey: 'manage', enabled: true },
              { moduleKey: 'billing', actionKey: 'manage', enabled: true },
              { moduleKey: 'settings', actionKey: 'manage', enabled: true },
            ],
      });
    }
    if (path === '/staff/roles' || path === '/staff/members' || path === '/staff/attendance') {
      state.staffReadStartedAt.push(Date.now());
      await new Promise((resolve) => setTimeout(resolve, 150));
      state.staffReadCompleted += 1;
      return json([]);
    }
    if (path === '/patients' && method === 'GET') {
      state.patientListReads += 1;
      return json({ items: state.patients, totalPages: 1 });
    }
    if (path === '/patients' && method === 'POST') {
      const requestBody: unknown = route.request().postDataJSON();
      if (
        typeof requestBody !== 'object'
        || requestBody === null
        || !('fullName' in requestBody)
        || typeof requestBody.fullName !== 'string'
        || !('mobile' in requestBody)
        || typeof requestBody.mobile !== 'string'
        || !('gender' in requestBody)
        || typeof requestBody.gender !== 'string'
      ) {
        throw new Error('The patient API mock received an invalid create payload.');
      }
      state.patientCreatePayload = {
        fullName: requestBody.fullName,
        mobile: requestBody.mobile,
        gender: requestBody.gender,
      };
      const patient: TestPatient = {
        id: '00000000-0000-4000-8000-000000000003',
        patientCode: 'E2E-0001',
        fullName: requestBody.fullName,
        mobile: requestBody.mobile,
        gender: requestBody.gender,
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
      };
      state.patients.unshift(patient);
      return json(patient, 201);
    }
    if (path === '/appointments/queue' && method === 'GET') {
      return json(role === 'NURSE' ? [nurseQueueEntry] : []);
    }
    if (path === '/appointments/doctors' && method === 'GET') return json(state.doctors);
    if (path === '/appointments/check-ins' && method === 'POST') {
      state.checkInPayload = route.request().postDataJSON() as Record<string, unknown>;
      return json({ id: 'e2e-queue-entry', tokenNumber: 1 });
    }
    if (/^\/nursing\/queue\/[^/]+\/intake$/.test(path)) {
      if (method === 'GET') return json(null);
      if (method === 'PATCH') {
        const requestBody = route.request().postDataJSON() as Record<string, unknown>;
        state.nurseIntakePayload = requestBody;
        return json({
          ...requestBody,
          id: '00000000-0000-4000-8000-000000000006',
          patientId: nursePatient.id,
          queueTokenId: nurseQueueEntry.id,
        });
      }
    }
    if (path === '/notifications' && method === 'GET') return json(state.notifications);
    if (path.startsWith('/notifications/') && path.endsWith('/read') && method === 'PATCH') {
      const notificationId = path.split('/')[2];
      state.notificationReads.push(notificationId);
      const notification = state.notifications.find((item) => item.id === notificationId);
      if (notification) notification.status = 'READ';
      return json(notification || null);
    }
    if (path === '/patients/drafts') return json([]);
    if (path === '/patients/next-id') return json({ patientCode: 'E2E-0001' });
    if (path === '/patients/dashboard-stats') {
      return json({
        totalPatients: state.patients.length,
        newPatientsThisMonth: state.patients.length,
        patientsSeenToday: 0,
      });
    }
    if (path === '/clinic/form-options' && method === 'GET') return json(state.clinicFormOptions);
    if (path === '/clinic/form-options' && method === 'PUT') {
      const requestBody = route.request().postDataJSON() as {
        items: Array<{
          id?: string;
          category: string;
          value: string;
          label: string;
          active: boolean;
          sortOrder: number;
        }>;
      };
      state.clinicFormOptions = requestBody.items.map((item, index) => ({
        id: item.id || `new-option-${index}`,
        category: item.category,
        value: item.value,
        label: item.label,
        active: item.active,
        sortOrder: item.sortOrder,
      }));
      return json(state.clinicFormOptions);
    }
    if (path === '/clinic/settings') return json({});
    if (path.startsWith('/procurement/') || path.startsWith('/pharmacy/')) return json([]);
    if (url.searchParams.has('page')) return json({ items: [], totalPages: 1 });
    return json([]);
  });

  return state;
}

test('unauthenticated clinic visitors are directed to sign in', async ({ page }) => {
  await mockUnauthenticatedClinicApi(page);
  await page.goto('/index.html');

  await expect(page.locator('#cskLoginGateForm')).toBeVisible();
  await expect(page.locator('#cskLoginGateTitle')).toHaveText('Admin + Doctor sign in');
  await expect(page.locator('#cskAdminDoctorPortal')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#cskFrontOfficePortal')).toBeVisible();
  await expect(page.locator('#cskLoginGateAccessCodeField')).toBeVisible();
  await expect(page.locator('#cskLoginGateForm [name="accessCode"]')).toHaveAttribute('required', '');
  await expect(page.locator('#cskLoginGateForm button[type="submit"]')).toHaveText('Sign in securely');
  await expect(page.locator('#cskLoginFullscreen')).toHaveAttribute('aria-label', 'Enter full screen');
  await expect(page.locator('#cskLoginGateForm label').first()).toContainText('Email, mobile number or employee ID');
  await expect(page.locator('#cskLoginGateForm [name="identifier"]')).toHaveAttribute(
    'placeholder',
    'name@clinic.com or employee ID',
  );
  await expect(page.locator('.app')).toBeHidden();
});

test('sign-in screen separates Admin + Doctor and Front Office + Nurse access', async ({ page }) => {
  await mockAuthenticatedClinicApi(page, 'NURSE');
  await page.goto('/index.html');
  await expect(page.locator('#cskAdminDoctorPortal')).toHaveAttribute('aria-current', 'page');
  await page.locator('#cskFrontOfficePortal').click();
  await expect(page).toHaveURL(/workspace=front-office#patients$/);
  await expect(page.locator('#cskLoginGateTitle')).toHaveText('Front Office + Nurse sign in');
  await expect(page.locator('#cskLoginGateAccessCodeField')).toBeHidden();
  await expect(page.locator('#cskFrontOfficePortal')).toHaveAttribute('aria-current', 'page');
  await page.locator('#cskAdminDoctorPortal').click();
  await expect(page).toHaveURL(/workspace=admin-doctor#overview$/);
  await expect(page.locator('#cskLoginGateTitle')).toHaveText('Admin + Doctor sign in');
  await expect(page.locator('#cskLoginGateAccessCodeField')).toBeVisible();
  await expect(page.locator('#cskLoginGateForm [name="accessCode"]')).toHaveValue('123456');

  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-nurse@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateError')).toContainText('Only Admin or Doctor accounts');
  await expect(page.locator('.app')).toBeHidden();
});

test('account options stay within the viewport on narrow screens', async ({ page }) => {
  await mockAuthenticatedClinicApi(page);
  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await page.waitForTimeout(500);

  await page.setViewportSize({ width: 360, height: 640 });
  await page.locator('#mobileMenu').click();
  await page.locator('.account-menu-wrap').scrollIntoViewIfNeeded();
  await page.locator('.account-menu-wrap .more-button').click();
  const accountOptions = page.locator('#accountOptionsPanel');
  await expect(accountOptions).toBeVisible();

  const bounds = await accountOptions.boundingBox();
  if (!bounds) throw new Error('The account options menu should have visible bounds.');
  expect(bounds.x).toBeGreaterThanOrEqual(8);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(352);
});

test('direct workspace and prototype URLs keep clinic content behind sign in', async ({ page }) => {
  await mockUnauthenticatedClinicApi(page);

  for (const path of [
    '/',
    '/admin',
    '/doctor',
    '/front-office',
    '/index.html?workspace=nurse#nurse',
    '/index.html?workspace=doctor#doctor',
  ]) {
    await page.goto(path);
    await expect(page.locator('#cskLoginGateForm')).toBeVisible();
    await expect(page.locator('.app')).toBeHidden();
    await page.evaluate(() => {
      document.getElementById('consultationPrescriptionModal')?.classList.remove('hidden');
    });
    await expect(page.locator('#consultationPrescriptionModal')).toBeHidden();
  }
});

test('keeps the login gate visible if authorization data cannot load after login', async ({ page }) => {
  await mockAuthenticatedClinicApi(page, 'CLINIC_ADMIN', true);
  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm [name="password"]').press('Enter');

  await expect(page.locator('#cskLoginGateForm')).toBeVisible();
  await expect(page.locator('.app')).toBeHidden();
  await expect(page.locator('#cskLoginGateError')).toContainText('Unable to load authorized clinic data');
});

test('invalid clinic credentials stay on the sign-in screen', async ({ page }) => {
  let loginRequestCount = 0;
  await mockUnauthenticatedClinicApi(page);
  await page.route('**/api/auth/login', async (route) => {
    loginRequestCount += 1;
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Invalid email or password.' }),
    });
  });

  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('staff@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('InvalidPassword123!');
  await page.locator('#cskLoginGateForm [name="accessCode"]').fill('123456');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();

  await expect(page.locator('#cskLoginGateError')).toContainText('Invalid email or password.');
  await expect(page.locator('#toast')).not.toContainText('Not saved');
  await expect(page.locator('#cskLoginGateForm')).toBeVisible();
  expect(loginRequestCount).toBe(1);
});

test('patient records reload only after signing in again after a browser refresh', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  await page.goto('/index.html');
  await expect(page.locator('#cskLoginGateForm')).toBeVisible();

  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();

  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await expect(page.locator('#sidebarUserName')).toHaveText('e2e admin');
  await page.locator('#workspaceSwitcherToggle').click();
  await expect(page.locator('#workspaceSwitcherToggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#adminWorkspaceOption')).toBeVisible();
  await expect(page.locator('#doctorWorkspaceOption')).toBeVisible();
  await expect(page.locator('#frontOfficeWorkspaceOption')).toBeVisible();
  await expect(page.locator('#frontOfficeWorkspaceOption')).toContainText('Front Office + Nurse');
  await expect(page.locator('.workspace-quick-link:not(.hidden)')).toHaveCount(3);
  await page.locator('a[data-section="patients"]').click();
  await page.locator('#patientSearch').waitFor();
  await expect(page.locator('#patientResultCount')).toContainText('0 records');

  await page.locator('#patients .patient-directory-actions [data-open-modal="patientModal"]').click();
  await page.locator('#patientForm [name="firstName"]').fill('E2E Test');
  await page.locator('#patientForm [name="lastName"]').fill('Patient');
  await page.locator('#patientForm [name="gender"]').selectOption('Female');
  await page.locator('#patientForm [name="phone"]').fill('9876543210');
  await page.locator('#patientModal .patient-form-footer [data-patient-save-button]').click();

  await expect(page.locator('#patientRegistrationSuccess')).toBeVisible();
  await expect(page.locator('#registeredPatientName')).toHaveText('E2E Test Patient');
  expect(api.loginRequests).toBe(1);
  expect(api.loginAccessCodes).toEqual(['123456']);
  expect(api.patients).toHaveLength(1);
  expect(api.patientCreatePayload).toEqual({
    fullName: 'E2E Test Patient',
    mobile: '9876543210',
    gender: 'FEMALE',
  });

  await page.reload();
  await expect(page.locator('#cskLoginGateForm')).toBeVisible();
  await expect(page.locator('.app')).toBeHidden();

  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();

  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await expect(page.locator('#sidebarUserName')).toHaveText('e2e admin');
  await expect(page.locator('#patientsTable')).toContainText('E2E Test Patient');
  expect(api.loginRequests).toBe(2);
  expect(api.patientListReads).toBeGreaterThanOrEqual(2);

  await page.locator('#workspaceSwitcherToggle').click();
  await page.locator('#doctorWorkspaceOption').focus();
  await page.locator('#doctorWorkspaceOption').press('Enter');
  await expect(page).toHaveURL(/workspace=doctor#doctor/);
  await expect(page.locator('body')).toHaveClass(/workspace-doctor/);
  await expect(page.locator('#doctor')).toBeVisible();
});

test('doctor can review a queued patient, download a prescription PDF, and resume a saved draft before completion', async ({ page }) => {
  test.setTimeout(120_000);
  const api = await mockAuthenticatedClinicApi(page, 'DOCTOR');
  const patient: TestPatient = {
    id: '00000000-0000-4000-8000-000000000103',
    patientCode: 'E2E-DOC-0001',
    fullName: 'Guna S',
    mobile: '9876543210',
    gender: 'FEMALE',
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
  };
  const encounterId = '00000000-0000-4000-8000-000000000104';
  const queueEntry = {
    id: '00000000-0000-4000-8000-000000000105',
    patientId: patient.id,
    patient: {
      id: patient.id,
      fullName: patient.fullName,
      patientCode: patient.patientCode,
      mobile: patient.mobile,
      gender: patient.gender,
      createdAt: patient.createdAt,
    },
    doctor: { id: '00000000-0000-4000-8000-000000000001', email: 'e2e-doctor@example.test' },
    encounter: { id: encounterId, encounterType: 'OPD' },
    tokenNumber: 3,
    queueDate: new Date().toISOString(),
    createdAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    status: 'WAITING',
    priority: 'URGENT',
    reason: 'E2E doctor queue',
    encounterType: 'OPD',
  };
  const visitRecord = {
    id: encounterId,
    patientId: patient.id,
    visitDate: new Date().toISOString(),
    encounterType: 'OPD',
    diagnosis: 'Test diagnosis',
    bloodPressure: '',
    systolicMmHg: '',
    diastolicMmHg: '',
    pulseBpm: '',
    temperatureC: '',
    temperatureF: '',
    temperatureEnteredUnit: '',
    spo2Percent: '',
    cbgMgDl: '',
    heightCm: '',
    weightKg: '',
    bmi: '',
    vitalsRecord: {
      bloodPressure: '120/80',
      systolicMmHg: 120,
      diastolicMmHg: 80,
      pulseBpm: 72,
      temperatureC: 37,
      temperatureF: 98.6,
      temperatureEnteredUnit: 'CELSIUS',
      spo2Percent: 98,
      cbgMgDl: 105,
      heightCm: 165,
      weightKg: 62,
      bmi: 22.8,
    },
    prescriptionVersions: [{
      id: '00000000-0000-4000-8000-000000000106',
      revision: 1,
      createdAt: new Date().toISOString(),
      doctorName: 'Dr. E2E',
      diagnosisName: 'Test diagnosis',
      medications: [{
        section: 'TABLET',
        name: 'Paracetamol',
        dosage: '500 mg',
        frequency: '1-0-1',
        durationDays: 3,
        quantity: 6,
        instructions: 'After food',
      }],
      ivFluids: [],
      investigations: [],
    }],
  };
  api.patients.push(patient);
  let completedQueueUpdates = 0;

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, '');
    const json = (body: unknown, status = 200) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });

    if (path === '/appointments/queue') return json([queueEntry]);
    if (path === `/appointments/queue/${queueEntry.id}/status`) {
      const requestBody = JSON.parse(route.request().postData() || '{}') as { status?: string };
      queueEntry.status = requestBody.status || queueEntry.status;
      if (queueEntry.status === 'COMPLETED') completedQueueUpdates += 1;
      return json(queueEntry);
    }
    if (path === `/patients/${patient.id}`) return json(patient);
    if (path === `/patients/${patient.id}/records`) return json([visitRecord]);
    if (path === `/patients/${patient.id}/history`) {
      return json({ medicalConditions: [], familyHistoryMembers: [] });
    }
    if (path === `/patients/${patient.id}/vitals`) return json([]);
    if (path === `/patients/${patient.id}/external-records`) return json([]);
    if (path === `/nursing/queue/${queueEntry.id}/intake`) return json({ message: 'Intake unavailable.' }, 403);
    return route.fallback();
  });

  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-doctor@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();

  await expect(page.locator('#doctorWorkspaceClinicianName')).toHaveText('e2e doctor');
  const queuePatient = page.locator(`[data-doctor-select-token="${queueEntry.id}"]`);
  await expect(queuePatient).toBeVisible();
  await expect(queuePatient).toContainText('Urgent priority');
  await expect(queuePatient).toContainText(/In queue · \d+ min/);
  await queuePatient.click();
  await expect(page.locator('#doctorWorkspacePatient .doctor-patient-header h2')).toContainText('Guna S');
  await expect(page.locator('.doctor-safety-summary')).toContainText('Allergy status');
  await expect(page.locator('.doctor-safety-summary')).toContainText('Not confirmed');
  await expect(page.locator(`[data-doctor-open-consultation="${queueEntry.id}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-prescription-download="00000000-0000-4000-8000-000000000106"]`)).toBeVisible();

  await page.evaluate(() => {
    localStorage.setItem('cskClinicPrescriptionPrintCalibration', JSON.stringify({
      rxYmm: 111,
      fields: {
        visitDateDay: { xMm: 24, underlineYmm: 77, adjustXmm: 0, adjustYmm: 0 },
        patientName: { xMm: 25, underlineYmm: 91, adjustXmm: 0, adjustYmm: 0 },
        patientAge: { xMm: 30, underlineYmm: 102, adjustXmm: 0, adjustYmm: 0 },
        patientGender: { xMm: 52, underlineYmm: 102, adjustXmm: 0, adjustYmm: 0 },
        followUpDateDay: { xMm: 155, underlineYmm: 77, adjustXmm: 0, adjustYmm: 0 },
      },
    }));
  });
  expect(await page.evaluate(() => localStorage.getItem('cskClinicPrescriptionPrintCalibration'))).toContain('"rxYmm":111');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('[data-prescription-download="00000000-0000-4000-8000-000000000106"]').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/Guna S-Prescription-.*\.pdf$/i);
  const pdfPath = await download.path();
  const pdfBytes = await (await import('node:fs/promises')).readFile(pdfPath);
  expect(pdfBytes.byteLength).toBeGreaterThan(10000);
  const mediaBox = pdfBytes.toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
  expect(mediaBox).not.toBeNull();
  if (!mediaBox) throw new Error('Prescription PDF is missing its page dimensions.');
  expect(Number(mediaBox[1])).toBeCloseTo((215 * 72) / 25.4, 1);
  expect(Number(mediaBox[2])).toBeCloseTo((275 * 72) / 25.4, 1);
  await expect(page.locator('#toast')).toContainText('Prescription PDF downloaded.');

  const previewPromise = page.waitForEvent('popup');
  await page.locator('[data-prescription-print="00000000-0000-4000-8000-000000000106"]').click();
  const preview = await previewPromise;
  await expect(preview.locator('#prescriptionPreview')).toHaveClass(/preview-data-only/);
  await expect(preview.locator('.print-sheet')).toHaveCount(1);
  await expect(preview.locator('.print-paper-note').first()).toContainText('215 x 275 mm');
  await expect(preview.locator('.template-image')).toBeHidden();
  await expect(preview.locator('.medicine-table thead')).toContainText('M-A-N');
  await expect(preview.locator('.medicine-table thead')).toContainText('No.');
  await expect(preview.locator('.injection-table')).toHaveCount(0);
  await expect(preview.locator('.medicine-table tbody tr')).toContainText('Paracetamol');
  for (const [fieldId, expectedValue] of Object.entries({
    vitalSystolic: '120',
    vitalDiastolic: '80',
    vitalPulse: '72',
    vitalTemperature: '37',
    vitalSpo2: '98',
    vitalCbg: '105',
    vitalHeight: '165',
    vitalWeight: '62',
    vitalBmi: '22.8',
  })) {
    await expect(preview.locator(`[data-layout-field="${fieldId}"]`)).toHaveText(expectedValue);
  }
  await expect(preview.locator('[data-layout-field="vitalTemperature"]')).not.toContainText('98.6');
  const patientNameField = preview.locator('[data-layout-field="patientName"]');
  await expect(patientNameField).toHaveCount(1);
  expect(await patientNameField.evaluate((element) => (element as HTMLElement).style.left)).toBe('25mm');
  await expect(preview.locator('[data-layout-field="visitDateDay"]')).toHaveText(/^\d{1,2}$/);
  await expect(preview.locator('.medicine-table thead th').first()).toHaveCSS('white-space', 'nowrap');
  await expect(preview.locator('.print-paper-note').first()).toContainText('100% / Actual size');
  expect(await preview.locator('style').first().textContent()).toContain('@page{size:215mm 275mm;margin:0}');
  await expect(preview.locator('.prescription-page')).toHaveClass(/print-sheet/);
  await preview.emulateMedia({ media: 'print' });
  const printPageDimensions = await preview.locator('.print-sheet').evaluate((element) => {
    const styles = getComputedStyle(element);
    const bounds = element.getBoundingClientRect();
    return {
      width: bounds.width,
      height: bounds.height,
      margin: styles.margin,
      transform: styles.transform,
      templateDisplay: getComputedStyle(element.querySelector('.template-image')!).display,
      controlsDisplay: getComputedStyle(document.querySelector('.print-controls')!).display,
    };
  });
  expect(printPageDimensions.width).toBeCloseTo((215 * 96) / 25.4, 1);
  expect(printPageDimensions.height).toBeCloseTo((275 * 96) / 25.4, 1);
  expect(printPageDimensions.margin).toBe('0px');
  expect(printPageDimensions.transform).toBe('none');
  expect(printPageDimensions.templateDisplay).toBe('none');
  expect(printPageDimensions.controlsDisplay).toBe('none');
  await preview.emulateMedia({ media: 'screen' });
  await preview.locator('.print-calibration > summary').click();
  const patientNameCalibration = preview.locator('tr[data-field-calibration="patientName"]');
  const patientNamePosition = patientNameCalibration.locator('[data-field-position]');
  await expect(patientNamePosition).toHaveText(/X 25\.0 \/ Y 78\.0 mm/);
  await expect(preview.locator('[data-field-position="visitDateDay"]')).toHaveText('X 24.0 / Y 63.5 mm');
  await expect(preview.locator('[data-field-position="followUpDateDay"]')).toHaveText('X 155.0 / Y 65.5 mm');
  await expect(preview.locator('[data-field-position="patientAge"]')).toHaveText('X 30.0 / Y 90.5 mm');
  await expect(preview.locator('[data-field-position="patientGender"]')).toHaveText('X 52.0 / Y 90.5 mm');
  await expect(preview.locator('[data-layout-key="rxYmm"]')).toHaveValue('101');
  const migratedCalibration = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('cskClinicPrescriptionPrintCalibration') || '{}')
  );
  expect(migratedCalibration.calibrationVersion).toBe(4);
  expect(migratedCalibration.rxYmm).toBe(101);
  expect(migratedCalibration.fields.visitDateDay.adjustYmm).toBe(-13.5);
  expect(migratedCalibration.fields.patientName.adjustYmm).toBe(-13);
  expect(migratedCalibration.fields.vitalSystolic.adjustYmm).toBe(-11.5);
  expect(migratedCalibration.fields.knownCase1.adjustYmm).toBe(-5);
  expect(migratedCalibration.diagnosisYmm).toBe(83.5);
  await expect(preview.locator('[data-layout-key="medicineColumns"]')).toHaveValue('8,34,13,20,10,15');
  await expect(preview.locator('[data-layout-key="injectionColumns"]')).toHaveValue('8,32,16,13,21,10');
  const versionTwoCalibration = {
    ...migratedCalibration,
    calibrationVersion: 2,
    diagnosisYmm: 85.5,
    medicineColumns: [7.56, 34.45, 11.76, 21.01, 10.08, 15.14],
    injectionColumns: [7.56, 32.77, 14.29, 10.92, 24.37, 10.09],
    fields: { ...migratedCalibration.fields },
  };
  for (const fieldId of [
    'visitDateDay', 'visitDateMonth', 'visitDateYear',
    'followUpDateDay', 'followUpDateMonth', 'followUpDateYear',
    'patientName', 'patientAge', 'patientGender',
    'vitalSystolic', 'vitalDiastolic', 'vitalPulse', 'vitalTemperature', 'vitalSpo2', 'vitalCbg',
    'vitalHeight', 'vitalWeight', 'vitalBmi', 'knownCase1', 'knownCase2', 'knownCase3',
    'investigation1', 'investigation2', 'referralDetails',
  ]) {
    versionTwoCalibration.fields[fieldId] = {
      ...versionTwoCalibration.fields[fieldId],
      adjustYmm: 0,
    };
  }
  const versionTwoPreviewPromise = page.waitForEvent('popup');
  await page.evaluate((calibration) => {
    localStorage.setItem('cskClinicPrescriptionPrintCalibration', JSON.stringify(calibration));
  }, versionTwoCalibration);
  await page.locator('[data-prescription-print="00000000-0000-4000-8000-000000000106"]').click();
  const versionTwoPreview = await versionTwoPreviewPromise;
  await versionTwoPreview.locator('.print-calibration > summary').click();
  await expect(versionTwoPreview.locator('[data-field-position="patientName"]')).toHaveText('X 25.0 / Y 89.0 mm');
  await expect(versionTwoPreview.locator('[data-field-position="vitalSystolic"]')).toHaveText('X 36.0 / Y 108.5 mm');
  await expect(versionTwoPreview.locator('[data-field-position="knownCase1"]')).toHaveText('X 9.0 / Y 191.0 mm');
  await expect(versionTwoPreview.locator('[data-layout-key="medicineColumns"]')).toHaveValue('8,34,13,20,10,15');
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('cskClinicPrescriptionPrintCalibration') || '{}').calibrationVersion
  )).toBe(4);
  await versionTwoPreview.close();
  await preview.locator('.print-field-calibration > summary').click();
  await patientNameCalibration.getByRole('button', { name: 'Move Up Patient Name' }).click();
  await expect(patientNamePosition).toHaveText(/X 25\.0 \/ Y 77\.[7-8] mm/);
  await patientNameCalibration.getByRole('button', { name: 'Move Down Patient Name' }).click();
  await expect(patientNamePosition).toHaveText(/X 25\.0 \/ Y 77\.[89] mm|X 25\.0 \/ Y 78\.0 mm/);
  await patientNameCalibration.getByRole('button', { name: 'Reset Field Position Patient Name' }).click();
  await expect(patientNamePosition).toHaveText(/X 25\.0 \/ Y 78\.0 mm|X 25\.0 \/ Y 77\.0 mm/);
  await preview.getByRole('button', { name: 'Save Calibration' }).click();
  await preview.getByRole('button', { name: 'Full Preview' }).click();
  await expect(preview.locator('.template-image')).toBeVisible();
  await preview.getByRole('button', { name: 'Data-Only Preview' }).click();
  await expect(preview.locator('.template-image')).toBeHidden();
  await preview.evaluate(() => { window.print = () => {}; });
  await preview.getByRole('button', { name: 'Test Print' }).click();
  await expect(preview.locator('[data-layout-field="patientName"]')).toHaveText('TEST PATIENT');
  await expect(preview.locator('[data-layout-field="vitalSystolic"]')).toHaveText('120');
  await expect(preview.locator('[data-layout-field="followUpDateDay"]')).toHaveText('23');
  await expect(preview.locator('.diagnosis-field')).toHaveText('Test diagnosis - ALIGNMENT ONLY');
  await expect(preview.locator('.medicine-table tbody')).toContainText('SAMPLE MEDICINE / SAMPLE STRENGTH');
  await expect(preview.locator('.medicine-table thead')).toContainText('No.');
  await expect(preview.locator('.injection-table tbody')).toContainText('SAMPLE INJECTION / SAMPLE STRENGTH');
  await expect(preview.locator('.injection-table thead')).toContainText('Freq.');
  await expect(preview.locator('.injection-table thead')).not.toContainText('Frequency');
  await expect(preview.locator('.rx-plain-entry').first()).toContainText('Test additional advice');
  for (const [fieldId, expectedValue] of Object.entries({
    visitDateDay: '16',
    visitDateMonth: '12',
    visitDateYear: '2026',
    followUpDateDay: '23',
    followUpDateMonth: '12',
    followUpDateYear: '2026',
    patientAge: '52',
    patientGender: 'Female',
    vitalSystolic: '120',
    vitalDiastolic: '80',
    vitalPulse: '72',
    vitalTemperature: '37.0',
    vitalSpo2: '98',
    vitalCbg: '105',
    vitalHeight: '165',
    vitalWeight: '62',
    vitalBmi: '22.8',
    knownCase1: 'Test known case',
    knownCase2: 'Test history line 2',
    knownCase3: 'Test history line 3',
    investigation1: 'Test investigation 1',
    investigation2: 'Test investigation 2',
    referralDetails: 'Test referral details',
  })) {
    await expect(preview.locator(`[data-layout-field="${fieldId}"]`)).toHaveText(expectedValue);
  }
  await expect(preview.locator('.template-image')).toHaveCount(1);
  await expect(preview.locator('#prescriptionPreview')).not.toContainText('Guna S');

  await page.locator(`[data-doctor-call-token="${queueEntry.id}"]`).click();
  await page.locator(`[data-start-queue-consultation="${queueEntry.id}"]`).click();
  const consultationModal = page.locator('#consultationPrescriptionModal');
  await expect(consultationModal).toBeVisible();
  await page.locator('#consultationPrescriptionModal .consultation-form-footer [data-cancel-consultation]').click();
  await expect(consultationModal).toBeHidden();
  await page.locator('#refreshDoctorQueue').click();
  await expect(page.locator(`[data-doctor-continue-consultation="${queueEntry.id}"]`)).toBeVisible();
  await expect(page.locator(`[data-doctor-open-consultation="${queueEntry.id}"]`)).toHaveCount(0);
  await page.locator(`[data-doctor-continue-consultation="${queueEntry.id}"]`).click();
  await expect(consultationModal).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(window, 'CSKClinicMedicineRateImport', {
      configurable: true,
      value: [
        { name: 'E2E rate-list tablet', productSize: '250 mg', mrp: 5.25 },
        { name: 'E2E global injection', productSize: '10 mg/mL', mrp: 8.5 },
      ],
    });
  });
  await consultationModal.locator('.consultation-workspace-tabs [data-consultation-tab="prescription"]').click();
  const tabletCatalog = consultationModal.locator('details.rx-catalog-search').nth(0);
  await tabletCatalog.locator('summary').click();
  await tabletCatalog.locator('[data-rx-search="tablets"]').fill('E2E rate-list');
  await expect(tabletCatalog.locator('[data-rx-add-catalog]')).toContainText('E2E rate-list tablet');
  await tabletCatalog.locator('[data-rx-add-catalog]').click();
  await expect(consultationModal.locator('[data-rx-rows="tablets"] .rx-medication-row')).toHaveCount(1);
  await expect(consultationModal.locator('[data-rx-rows="tablets"] [name="name"]')).toHaveValue('E2E rate-list tablet');

  const injectionCatalog = consultationModal.locator('details.rx-catalog-search').nth(1);
  await injectionCatalog.locator('summary').click();
  await injectionCatalog.locator('[data-rx-search="injections"]').fill('E2E global injection');
  await expect(injectionCatalog.locator('[data-rx-add-catalog]')).toContainText('E2E global injection');
  await injectionCatalog.locator('[data-rx-add-catalog]').click();
  await expect(consultationModal.locator('[data-rx-rows="injections"] .rx-medication-row')).toHaveCount(1);
  await expect(consultationModal.locator('[data-rx-rows="injections"] [name="name"]')).toHaveValue('E2E global injection');

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#consultationPrescriptionModal .consultation-form-footer [data-cancel-consultation]').click();
  await expect(consultationModal).toBeHidden();
  await page.locator(`[data-doctor-complete-token="${queueEntry.id}"]`).click();
  await expect(consultationModal).toBeVisible();
  await expect(page.locator('#consultationDraftBanner')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Restore and save it');
  expect(completedQueueUpdates).toBe(0);
  await page.locator('#consultationDraftBanner .clinical-draft-restore').click();
  await consultationModal.locator('.consultation-workspace-tabs [data-consultation-tab="prescription"]').click();
  const tabletRows = consultationModal.locator('[data-rx-rows="tablets"] .rx-medication-row');
  await expect(tabletRows).toHaveCount(1);
  const originalTablet = tabletRows.nth(0);
  await expect(originalTablet.locator('[data-rx-serial]')).toHaveText('1');
  await originalTablet.locator('[data-rx-edit-row]').click();
  await expect(originalTablet.locator('[name="dosage"]')).toBeDisabled();
  await originalTablet.locator('[data-rx-edit-row]').click();
  await expect(originalTablet.locator('[name="dosage"]')).toBeEnabled();
  await originalTablet.locator('[name="name"]').fill('Original tablet');
  await originalTablet.locator('[data-rx-duplicate-row]').click();
  await expect(tabletRows).toHaveCount(2);
  await tabletRows.nth(1).locator('[name="name"]').fill('Duplicate tablet');
  await expect(tabletRows.nth(1).locator('[data-rx-serial]')).toHaveText('2');
  await tabletRows.nth(0).locator('[data-rx-move-down]').click();
  await expect(tabletRows.nth(0).locator('[name="name"]')).toHaveValue('Duplicate tablet');
  await expect(tabletRows.nth(1).locator('[name="name"]')).toHaveValue('Original tablet');
  await tabletRows.nth(0).locator('[data-rx-remove-row]').click();
  await expect(tabletRows).toHaveCount(1);
  await expect(consultationModal.locator('[data-rx-rows="injections"] [name="name"]')).toHaveValue('E2E global injection');
});

test('walk-in check-in requires an active doctor and submits the selected doctor UUID', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  api.patients.push({
    id: '00000000-0000-4000-8000-000000000003',
    patientCode: 'E2E-CHECK-0001',
    fullName: 'Check-in Test Patient',
    mobile: '9876543210',
    gender: 'FEMALE',
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
  });
  api.doctors = [];

  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await page.locator('a[data-section="appointments"]').click();
  await page.locator('#openWalkInCheckIn').click();

  await expect(page.locator('#toast')).toContainText('No active doctors are available');
  await expect(page.locator('#checkInModal')).toBeHidden();

  const doctorId = '00000000-0000-4000-8000-000000000005';
  api.doctors = [{ id: doctorId, email: 'doctor@example.test' }];
  await page.locator('#openWalkInCheckIn').click();
  await expect(page.locator('#checkInModal')).toBeVisible();
  await page.locator('#checkInPatient').selectOption('00000000-0000-4000-8000-000000000003');
  await page.locator('#checkInDoctor').selectOption(doctorId);
  await page.locator('#checkInForm button[type="submit"]').click();

  await expect.poll(() => api.checkInPayload?.doctorId).toBe(doctorId);
  expect(api.checkInPayload?.patientId).toBe('00000000-0000-4000-8000-000000000003');
});

test('patient dashboard keeps its controls visible without page overflow on mobile', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  api.patients.push({
    id: '00000000-0000-4000-8000-000000000003',
    patientCode: 'E2E-DASH-0001',
    fullName: 'Dashboard Test Patient',
    mobile: '9876543210',
    gender: 'FEMALE',
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
  });

  await page.goto('/index.html?workspace=admin#patients');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await page.locator('a[data-section="patients"]').click();
  await expect(page.locator('#patientsTable')).toContainText('Dashboard Test Patient');
  await expect(page.locator('#patientPageTotal')).toHaveText('1');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.patient-module-nav > button')).toHaveCount(2);
  await expect(page.locator('#openPatientIntakeSubmissions')).toBeVisible();
  await expect(page.locator('#sharePatientIntake')).toBeVisible();
  await expect(page.locator('#openPatientDrafts')).toBeVisible();
  await expect(page.locator('#blankRegistrationForm')).toBeVisible();
  await expect(page.locator('#blankConsentForm')).toBeVisible();
  await expect(page.locator('#patientSearch')).toBeVisible();
  await expect(page.locator('#patientGenderFilter')).toBeVisible();
  await expect(page.locator('#patientNextPage')).toBeVisible();

  const layout = await page.evaluate(() => {
    const tableScroller = document.querySelector<HTMLElement>('.patient-directory-scroll');
    const table = document.querySelector<HTMLElement>('.patient-directory-scroll table');
    const cards = [...document.querySelectorAll<HTMLElement>('.patient-dashboard-stats .stat-card')];
    return {
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      tableWidth: table?.scrollWidth || 0,
      tableViewportWidth: tableScroller?.clientWidth || 0,
      statCardTops: cards.map((card) => Math.round(card.getBoundingClientRect().top)),
    };
  });

  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.tableWidth).toBeGreaterThan(layout.tableViewportWidth);
  expect(layout.statCardTops[1]).toBeGreaterThan(layout.statCardTops[0]);
  expect(layout.statCardTops[2]).toBeGreaterThan(layout.statCardTops[1]);

  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const documentWidth = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(documentWidth.content).toBeLessThanOrEqual(documentWidth.viewport);
  }
});

test('Front Office login rejects Admin credentials without opening Admin workspace', async ({ page }) => {
  await mockAuthenticatedClinicApi(page);
  const adminWorkspaceReloads: string[] = [];
  page.on('request', (request) => {
    if (!request.isNavigationRequest()) return;
    const url = new URL(request.url());
    if (url.searchParams.get('workspace') === 'admin') adminWorkspaceReloads.push(url.href);
  });

  await page.goto('/index.html?workspace=front-office#patients');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();

  await expect(page.locator('#cskLoginGateError')).toContainText('Only dedicated Nurse or Receptionist accounts');
  await expect(page.locator('#cskLoginGate')).toBeVisible();
  await expect(page).toHaveURL(/workspace=front-office#patients$/);
  expect(adminWorkspaceReloads).toHaveLength(0);
});

test('clinic requires a fresh login after refresh and in a new tab', async ({ page, context }) => {
  await mockAuthenticatedClinicApi(page);
  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm [name="password"]').press('Enter');

  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await page.reload();
  await expect(page.locator('#cskLoginGateForm')).toBeVisible();
  await expect(page.locator('.app')).toBeHidden();

  const newTab = await context.newPage();
  await newTab.goto('/index.html');
  await expect(newTab.locator('#cskLoginGateForm')).toBeVisible();
  await expect(newTab.locator('.app')).toBeHidden();
  await newTab.close();
});

test('one Admin and Doctor login opens all portals from Admin and only Doctor from Doctor', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm [name="password"]').press('Enter');

  await expect(page).toHaveURL(/workspace=admin#overview$/);
  await page.locator('#workspaceSwitcherToggle').focus();
  await page.locator('#workspaceSwitcherToggle').press('Enter');
  await expect(page.locator('#adminWorkspaceOption')).toBeVisible();
  await expect(page.locator('#doctorWorkspaceOption')).toBeVisible();
  await expect(page.locator('#frontOfficeWorkspaceOption')).toBeVisible();

  const documentNavigations: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest()) documentNavigations.push(request.url());
  });
  await page.locator('#doctorWorkspaceOption').click();
  await expect(page).toHaveURL(/workspace=doctor#doctor$/);
  await expect(page.locator('#doctor')).toBeVisible();
  expect(documentNavigations).toHaveLength(0);
  await expect(page.locator('a[data-section="overview"]')).toBeHidden();
  await expect(page.locator('a[data-section="patients"]')).toBeHidden();
  await expect(page.locator('a[data-section="nurse"]')).toBeHidden();
  await expect(page.locator('a[data-section="finance"]')).toBeHidden();
  await expect(page.locator('a[data-section="team"]')).toBeHidden();

  await page.locator('#frontOfficeWorkspaceOption').click();
  await expect(page.locator('#cskLoginGateTitle')).toHaveText('Front Office + Nurse sign in');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateError')).toContainText('Only dedicated Nurse or Receptionist accounts');
  await expect(page.locator('#cskLoginGate')).toBeVisible();

  api.authenticated = true;
  await page.evaluate(() => sessionStorage.setItem('csk-clinic-tab-session-v1', 'active'));
  await page.goto('/index.html?workspace=front-office#patients');
  await expect(page.locator('#cskLoginGate')).toBeVisible();
  await expect(page.locator('#cskLoginGateError')).toContainText('Only dedicated Nurse or Receptionist accounts');
});

test('restoring an admin session selects its workspace without reloading the sign-in page', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  api.authenticated = true;
  await page.addInitScript(() => sessionStorage.setItem('csk-clinic-tab-session-v1', 'active'));
  const documentNavigations: string[] = [];
  page.on('request', (request) => {
    if (!request.isNavigationRequest()) return;
    const url = new URL(request.url());
    if (url.pathname.endsWith('/index.html')) documentNavigations.push(url.href);
  });

  await page.goto('/index.html');

  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await expect(page).toHaveURL(/workspace=admin#overview$/);
  expect(documentNavigations).toHaveLength(1);
});

test('refreshes visible clinic data in place every 30 seconds and pauses while a modal is open', async ({ page }) => {
  await page.clock.install();
  const api = await mockAuthenticatedClinicApi(page);
  await page.goto('/index.html?workspace=admin#overview');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();

  const initialPatientReads = api.patientListReads;
  const initialPermissionReads = api.permissionReads;
  await page.clock.fastForward(30_000);
  await expect.poll(() => api.patientListReads).toBe(initialPatientReads + 1);
  expect(api.permissionReads).toBe(initialPermissionReads);

  await page.locator('#overview [data-open-modal="patientModal"]').click();
  const patientReadsWithModalOpen = api.patientListReads;
  await page.clock.fastForward(30_000);
  expect(api.patientListReads).toBe(patientReadsWithModalOpen);
});

test('authorized administrator can open the protected Nurse login form from the login gate', async ({ page }) => {
  await mockAuthenticatedClinicApi(page);
  await page.route('**/api/staff/roles', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        modules: [],
        actions: ['view', 'create', 'edit', 'delete', 'manage'],
        items: [
          { id: 'nurse-role', name: 'Front Office + Nurse', systemRole: 'NURSE', isBuiltIn: true, permissions: [] },
        ],
      }),
    });
  });
  await page.goto('/index.html');
  await page.locator('#cskLoginGateCreate').click();
  await expect(page.locator('#cskLoginGateForm')).toBeVisible();
  await expect(page.locator('#cskLoginGateTitle')).toHaveText('Administrator sign in');
  await expect(page.locator('#cskLoginGatePrimary .csk-login-help'))
    .toContainText('protected Nurse staff form will open directly');

  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();

  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await expect(page).toHaveURL(/workspace=admin#team$/);
  await expect(page.locator('#staffMemberModal')).toBeVisible();
  await expect(page.locator('#staffMemberForm [name="roleId"]')).toHaveValue('nurse-role');
  await expect(page.locator('#staffMemberForm [name="jobTitle"]')).toHaveValue('Nurse');
  await expect(page.locator('#staffMemberForm [name="department"]')).toHaveValue('Nursing');
  await expect(page.locator('#staffMemberForm [name="loginAccess"]')).toBeChecked();
  await expect(page.locator('#staffMemberForm [name="email"]')).toHaveAttribute('required', '');
  await expect(page.locator('#staffAdditionalRoles [value="nurse-role"]')).toBeChecked();
  await expect(page.locator('#staffAdditionalRoles [value="nurse-role"]')).toBeDisabled();
  await expect(page.locator('#staffAdditionalRoles')).toContainText('Front Office + Nurse (primary role)');
});

test('shows sign-in progress and opens the Nurse form before full clinic hydration finishes', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  api.blockPermissionRead = true;
  let releasePatientList = () => {};
  let markPatientListStarted = () => {};
  const patientListGate = new Promise<void>((resolve) => {
    releasePatientList = resolve;
  });
  const patientListStarted = new Promise<void>((resolve) => {
    markPatientListStarted = resolve;
  });
  await page.route('**/api/staff/roles', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        modules: [],
        actions: ['view', 'create', 'edit', 'delete', 'manage'],
        items: [
          { id: 'nurse-role', name: 'Front Office + Nurse', systemRole: 'NURSE', isBuiltIn: true, permissions: [] },
        ],
      }),
    });
  });
  await page.route((url) => new URL(url).pathname === '/api/patients', async (route) => {
    markPatientListStarted();
    await patientListGate;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ items: [], totalPages: 1 }),
    });
  });

  await page.goto('/index.html');
  await page.locator('#cskLoginGateCreate').click();
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  const submit = page.locator('#cskLoginGateForm button[type="submit"]');
  await submit.click();

  try {
    await api.permissionRefreshStarted;
    await expect(submit).toHaveText('Preparing Nurse form…');
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    api.releasePermissionRefresh();
    await patientListStarted;
    await expect(page.locator('#cskLoginGateForm')).toBeHidden();
    await expect(page.locator('#staffMemberModal')).toBeVisible();
  } finally {
    api.releasePermissionRefresh();
    releasePatientList();
  }
});

test('non-administrator cannot create staff login access from the login gate', async ({ page }) => {
  await mockAuthenticatedClinicApi(page, 'NURSE');
  await page.goto('/index.html');
  await page.locator('#cskLoginGateCreate').click();
  await expect(page.locator('#cskLoginGateTitle')).toHaveText('Administrator sign in');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-nurse@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();

  await expect(page.locator('#cskLoginGateError')).toContainText(
    'Administrator authorization is required to create new login access.',
  );
  await expect(page.locator('#cskLoginGateForm')).toBeVisible();
  await expect(page.locator('#staffMemberModal')).toBeHidden();
});

test('staff can open and mark a patient pre-registration workflow notification as read', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  api.notifications.push({
    id: 'intake-notification-1',
    title: 'New patient pre-registration',
    message: 'A patient submitted contact details. Review them before creating a patient record.',
    status: 'UNREAD',
    resourceType: 'patient_intake_submission',
    resourceId: 'intake-submission-1',
  });

  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();

  await page.locator('[data-header-popover-toggle="notificationsPanel"]').click();
  const notification = page.locator('[data-clinic-notification="intake-notification-1"]');
  await expect(notification).toContainText('New patient pre-registration');
  await notification.click();

  await expect(page.locator('#patientIntakeSubmissionsModal')).toBeVisible();
  expect(api.notificationReads).toEqual(['intake-notification-1']);
  expect(api.notifications[0].status).toBe('READ');
});

test('doctor and nurse workspaces receive cross-workspace realtime popups', async ({ page }) => {
  await mockAuthenticatedClinicApi(page);
  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await page.waitForTimeout(500);

  await page.evaluate(() => {
    const realtime = (window as Window & {
      CSKClinicRealtime: { handleEvent: (event: Record<string, unknown>) => void };
    }).CSKClinicRealtime;
    realtime.handleEvent({
      eventId: 'doctor-popup-test',
      type: 'PATIENT_CHECKED_IN',
      patientName: 'Test Patient',
      patientCode: 'E2E-001',
      doctorId: '00000000-0000-4000-8000-000000000005',
      queueTokenId: 'queue-1',
      tokenNumber: 4,
    });
  });
  await expect(page.locator('#doctorRealtimeNotifications .doctor-realtime-toast'))
    .toContainText('New Patient Assigned');
  await expect(page.locator('#doctorRealtimeNotifications .doctor-realtime-toast'))
    .toContainText('Test Patient');

  await page.evaluate(() => {
    const realtime = (window as Window & {
      CSKClinicRealtime: { handleEvent: (event: Record<string, unknown>) => void };
    }).CSKClinicRealtime;
    realtime.handleEvent({
      eventId: 'nurse-popup-test',
      type: 'VISIT_COMPLETED',
      patientName: 'Test Patient',
      doctorName: 'Dr. Test',
      queueTokenId: 'queue-1',
      tokenNumber: 4,
    });
  });
  await expect(page.locator('#nurseRealtimeNotifications .doctor-realtime-toast'))
    .toContainText('Doctor Completed Visit');

  await page.locator('[data-realtime-sound-toggle]').first().evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('[data-realtime-sound-toggle]').first()).toHaveAttribute('aria-pressed', 'true');
});

test('admins can save clinic form options and update patient and prescription suggestions', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();

  await page.locator('a[data-section="form-options"]').click();
  await expect(page.locator('#form-options')).toBeVisible();
  await expect(page.locator('#clinicFormOptionsBody tr[data-clinic-form-option-key]')).toHaveCount(2);
  await page.locator('#clinicFormOptionsBody tr[data-clinic-form-option-key]').nth(0)
    .locator('[data-clinic-form-option-field="label"]').fill('Penicillin allergy');
  await page.locator('#clinicFormOptionsBody tr[data-clinic-form-option-key]').nth(1)
    .locator('[data-clinic-form-option-active]').uncheck();

  await page.locator('#clinicFormOptionLabel').fill('Pollen');
  await page.locator('#clinicFormOptionAddForm button[type="submit"]').click();
  await page.locator('#clinicFormOptionList').selectOption('prescriptionFrequencies');
  await page.locator('#clinicFormOptionValue').fill('2-0-0');
  await page.locator('#clinicFormOptionLabel').fill('Morning (custom)');
  await page.locator('#clinicFormOptionAddForm button[type="submit"]').click();
  await page.locator('#saveClinicFormOptions').click();
  await expect(page.locator('#clinicFormOptionsStatus')).toHaveText('All changes saved');

  expect(api.clinicFormOptions).toContainEqual(expect.objectContaining({
    category: 'allergies',
    value: 'Latex',
    active: false,
  }));
  expect(api.clinicFormOptions).toContainEqual(expect.objectContaining({
    category: 'allergies',
    value: 'Pollen',
    active: true,
  }));
  expect(api.clinicFormOptions).toContainEqual(expect.objectContaining({
    category: 'allergies',
    value: 'Penicillin allergy',
    label: 'Penicillin allergy',
  }));
  expect(api.clinicFormOptions).toContainEqual(expect.objectContaining({
    category: 'prescriptionFrequencies',
    value: '2-0-0',
    label: 'Morning (custom)',
  }));

  await page.reload();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await expect(page.locator('#form-options')).toBeVisible();
  await expect(page.locator('#rxFrequencyOptions option[value="2-0-0"]')).toHaveCount(1);
  await page.locator('a[data-section="patients"]').click();
  await page.locator('#patients .patient-directory-actions [data-open-modal="patientModal"]').click();
  await expect(page.locator('#patientModal [data-patient-tag-group="notes"] [data-value="Pollen"]')).toBeVisible();
  await expect(page.locator('#patientModal [data-patient-tag-group="notes"] [data-value="Latex"]')).toHaveCount(0);
  await expect(page.locator('#rxFrequencyOptions option[value="2-0-0"]')).toHaveCount(1);
});

test('admins can invite one login with both Clinic Admin and Doctor access', async ({ page }) => {
  await mockAuthenticatedClinicApi(page);
  let createdStaffPayload: unknown;
  await page.route('**/api/staff/roles', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        modules: [],
        actions: ['view', 'create', 'edit', 'delete', 'manage'],
        items: [
          { id: 'admin-role', name: 'Clinic Admin', systemRole: 'CLINIC_ADMIN', isBuiltIn: true, permissions: [] },
          { id: 'doctor-role', name: 'Doctor', systemRole: 'DOCTOR', isBuiltIn: true, permissions: [] },
          { id: 'nurse-role', name: 'Front Office + Nurse', systemRole: 'NURSE', isBuiltIn: true, permissions: [] },
        ],
      }),
    });
  });
  await page.route('**/api/staff/members', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ items: [], total: 0, page: 1, pages: 0, summary: {} }),
      });
      return;
    }
    createdStaffPayload = route.request().postDataJSON();
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        member: { id: 'staff-profile', firstName: 'Clinic', lastName: 'Doctor' },
        invitationToken: 'one-time-invitation-token',
      }),
    });
  });
  page.on('dialog', (dialog) => void dialog.dismiss());
  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await expect(page).toHaveURL(/workspace=admin/);
  await page.locator('a[data-section="team"]').click();
  await expect(page.locator('#team')).toBeVisible();
  await page.locator('#staffAddButton').click();

  await page.locator('#staffMemberForm [name="firstName"]').fill('Clinic');
  await page.locator('#staffMemberForm [name="lastName"]').fill('Doctor');
  await page.locator('#staffMemberForm [name="phone"]').fill('+919876543210');
  await page.locator('#staffMemberForm [name="email"]').fill('doctor@clinic.test');
  await page.locator('#staffMemberForm [name="jobTitle"]').fill('Doctor');
  await page.locator('#staffMemberForm [name="department"]').selectOption('Clinical');
  await page.locator('#staffMemberForm [name="roleId"]').selectOption('admin-role');
  await page.locator('#staffMemberForm [name="loginAccess"]').check();
  await expect(page.locator('#staffAdditionalRolesSection')).toBeVisible();
  await expect(page.locator('#staffAdditionalRoles [value="nurse-role"]')).toBeVisible();
  await expect(page.locator('#staffAdditionalRoles [value="nurse-role"]')).toBeEnabled();
  await page.locator('#staffAdditionalRoles [value="doctor-role"]').check();
  await page.locator('#staffMemberForm button[type="submit"]').click();

  await expect.poll(() => createdStaffPayload).toMatchObject({
    email: 'doctor@clinic.test',
    roleId: 'admin-role',
    loginAccess: true,
    additionalRoleIds: ['doctor-role'],
  });
  await expect(page.locator('#staffMemberModal')).toBeHidden();
  await page.locator('#staffAddNurseButton').click();
  await expect(page.locator('#staffMemberForm [name="roleId"]')).toHaveValue('nurse-role');
  await expect(page.locator('#staffMemberForm [name="loginAccess"]')).toBeChecked();
});

test('staff edits show immediate saving feedback and do not wait for directory refresh', async ({ page }) => {
  await mockAuthenticatedClinicApi(page);
  const member = {
    id: 'staff-profile',
    employeeId: 'E2E-STAFF-001',
    firstName: 'E2E',
    lastName: 'Nurse',
    dateOfBirth: null,
    gender: null,
    phone: '+919876543210',
    email: 'nurse@clinic.test',
    address: null,
    jobTitle: 'Nurse',
    department: 'Nursing',
    roleId: 'nurse-role',
    role: { id: 'nurse-role', name: 'Front Office + Nurse', systemRole: 'NURSE' },
    joiningDate: '2026-12-10',
    employmentType: 'FULL_TIME',
    status: 'ACTIVE',
    manager: null,
    loginAccessEnabled: true,
    loginRoles: ['NURSE'],
  };
  let updatedPayload: Record<string, unknown> | null = null;
  let holdNextListRefresh = false;
  let markPatchStarted = () => {};
  let markRefreshStarted = () => {};
  let markRefreshCompleted = () => {};
  let releasePatch = () => {};
  let releaseRefresh = () => {};
  const patchStarted = new Promise<void>((resolve) => {
    markPatchStarted = resolve;
  });
  const patchGate = new Promise<void>((resolve) => {
    releasePatch = resolve;
  });
  const refreshStarted = new Promise<void>((resolve) => {
    markRefreshStarted = resolve;
  });
  const refreshCompleted = new Promise<void>((resolve) => {
    markRefreshCompleted = resolve;
  });
  const refreshGate = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });

  await page.route('**/api/staff/roles', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        modules: [],
        actions: ['view', 'create', 'edit', 'delete', 'manage'],
        items: [
          { id: 'nurse-role', name: 'Front Office + Nurse', systemRole: 'NURSE', isBuiltIn: true, permissions: [] },
        ],
      }),
    });
  });
  await page.route('**/api/staff/members**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, '');
    const method = route.request().method();
    const json = (body: unknown, status = 200) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });

    if (path === '/staff/members' && method === 'GET') {
      if (holdNextListRefresh) {
        markRefreshStarted();
        await refreshGate;
        markRefreshCompleted();
        holdNextListRefresh = false;
      }
      return json({ items: [member], total: 1, page: 1, pages: 1, summary: { totalMembers: 1, active: 1, withLogin: 1 } });
    }
    if (path === '/staff/members/staff-profile' && method === 'GET') return json(member);
    if (path === '/staff/members/staff-profile' && method === 'PATCH') {
      updatedPayload = route.request().postDataJSON() as Record<string, unknown>;
      markPatchStarted();
      await patchGate;
      holdNextListRefresh = true;
      return json({ ...member, ...updatedPayload });
    }
    return json({ message: 'Not found' }, 404);
  });

  await page.goto('/index.html');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await page.locator('a[data-section="team"]').click();
  await expect(page.locator('#staffMembersBody')).toContainText('E2E Nurse');
  await page.locator('#staffMembersBody [data-edit-staff="staff-profile"]').click();
  await expect(page.locator('#staffMemberModal')).toBeVisible();
  await page.locator('#staffMemberForm [name="jobTitle"]').fill('Senior Nurse');

  const saveButton = page.locator('#staffMemberForm button[type="submit"]');
  await expect(saveButton).toHaveCSS('touch-action', 'manipulation');
  const maxTransitionSeconds = await saveButton.evaluate((button) => Math.max(
    ...getComputedStyle(button).transitionDuration.split(',').map((duration) => {
      const value = duration.trim();
      const numericValue = Number.parseFloat(value);
      return value.endsWith('ms') ? numericValue / 1000 : numericValue;
    }),
  ));
  expect(maxTransitionSeconds).toBeLessThanOrEqual(0.08);

  try {
    await saveButton.click();
    await patchStarted;
    await expect(saveButton).toBeDisabled();
    await expect(saveButton).toHaveText('Saving changes…');
    releasePatch();
    await expect.poll(() => updatedPayload).toMatchObject({
      jobTitle: 'Senior Nurse',
      additionalRoleIds: [],
    });
    await refreshStarted;
    await expect(page.locator('#staffMemberModal')).toBeHidden();
    await expect(page.locator('#toast')).toHaveText('Staff profile updated.');
  } finally {
    releasePatch();
    releaseRefresh();
  }
  await refreshCompleted;
});

test('team navigation reuses permissions and loads staff panels concurrently', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  await page.goto('/index.html?workspace=admin#overview');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  expect(api.permissionReads).toBe(1);

  await page.locator('a[data-section="team"]').click();
  await expect(page.locator('#team')).toBeVisible();
  await expect.poll(() => api.staffReadStartedAt.length).toBe(3);
  await expect.poll(() => api.staffReadCompleted).toBe(3);
  expect(api.permissionReads).toBe(1);
  expect(Math.max(...api.staffReadStartedAt) - Math.min(...api.staffReadStartedAt)).toBeLessThan(100);

  await page.locator('a[data-section="patients"]').click();
  await page.locator('a[data-section="team"]').click();
  expect(api.staffReadStartedAt).toHaveLength(3);
  await page.locator('#staffRefreshButton').click();
  await expect.poll(() => api.staffReadCompleted).toBe(6);
  expect(api.permissionReads).toBe(1);
});

test('successful inventory saves do not wait for the full clinic refresh', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page);
  await page.goto('/index.html?workspace=admin#overview');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-admin@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();

  await page.goto('/index.html?workspace=front-office#patients');
  await expect(page).toHaveURL(/workspace=front-office#patients/);
  await expect(page.locator('a[data-section="pharmacy"]')).toBeVisible();

  api.blockPermissionRead = true;
  await page.locator('a[data-section="pharmacy"]').click();
  await page.locator('#pharmacy [data-pharmacy-tab="inventory"]').first().click();
  await expect(page.locator('#pharmacyInventory')).toBeVisible();
  await page.locator('#addMedicineButton').click();
  await page.locator('#medicineForm [name="name"]').fill('Fast save test medicine');
  await page.locator('#medicineForm [name="quantity"]').fill('5');
  await page.locator('#medicineForm [name="cost"]').fill('2');
  await page.locator('#medicineForm [name="price"]').fill('3');

  try {
    await page.locator('#medicineForm button[type="submit"]').click();
    await api.permissionRefreshStarted;
    await expect(page.locator('#medicineModal')).toBeHidden();
    await expect(page.getByText('Medicine added to inventory.')).toBeVisible();
  } finally {
    api.releasePermissionRefresh();
  }
});

test('pharmacy queue loads the selected latest prescription for a patient with multiple visits', async ({ page }) => {
  const patientId = '00000000-0000-4000-8000-000000000003';
  const medicineId = '00000000-0000-4000-8000-000000000222';
  const missingQuantityMedicineId = '00000000-0000-4000-8000-000000000231';
  const missingPriceMedicineId = '00000000-0000-4000-8000-000000000233';
  const patient = {
    id: patientId,
    fullName: 'Pharmacy Queue Patient',
    patientCode: 'E2E-RX-0001',
    mobile: '9876543210',
    gender: 'FEMALE',
  };
  await mockAuthenticatedClinicApi(page, 'NURSE');
  await page.route('**/api/patients/prescriptions', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: '00000000-0000-4000-8000-000000000223',
          patientId,
          patient,
          visitDate: '2026-02-01',
          prescriptionVersions: [
            {
              id: '00000000-0000-4000-8000-000000000224',
              revision: 2,
              createdAt: '2026-02-02T10:00:00.000Z',
              medications: [{ id: '00000000-0000-4000-8000-000000000225', medicineId, name: 'Latest visit medicine', quantity: 3 }],
            },
            {
              id: '00000000-0000-4000-8000-000000000226',
              revision: 1,
              createdAt: '2026-02-01T10:00:00.000Z',
              medications: [{ id: '00000000-0000-4000-8000-000000000227', medicineId, name: 'Old visit medicine', quantity: 3 }],
            },
          ],
        },
        {
          id: '00000000-0000-4000-8000-000000000228',
          patientId,
          patient,
          visitDate: '2026-03-01',
          prescriptionVersions: [{
            id: '00000000-0000-4000-8000-000000000229',
            revision: 3,
            createdAt: '2026-03-02T10:00:00.000Z',
            medications: [
              { id: '00000000-0000-4000-8000-000000000230', medicineId, name: 'Selected visit medicine', quantity: 3 },
              { id: '00000000-0000-4000-8000-000000000232', medicineId: missingQuantityMedicineId, name: 'Quantity missing medicine' },
              { id: '00000000-0000-4000-8000-000000000234', medicineId: missingPriceMedicineId, name: 'Price missing medicine', quantity: 2 },
              {
                id: '00000000-0000-4000-8000-000000000235',
                section: 'INJECTION',
                name: 'Unlinked test injection',
                strength: '10 mg/ml',
                dosage: '1 ml',
                route: 'IM',
                quantity: 1,
              },
            ],
          }],
        },
      ]),
    });
  });
  await page.route('**/api/medicines**', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: [{
          id: medicineId,
          name: 'Selected visit medicine',
          category: 'Bandage',
          productSize: '500 mg',
          quantity: 93,
          sellingPrice: 250,
          active: true,
        }, {
          id: missingQuantityMedicineId,
          name: 'Quantity missing medicine',
          productSize: '250 mg',
          batchNumber: 'E2E-QTY-01',
          quantity: 10,
          sellingPrice: 5,
          active: true,
        }, {
          id: missingPriceMedicineId,
          name: 'Price missing medicine',
          productSize: '100 mg',
          batchNumber: 'E2E-PRICE-01',
          quantity: 10,
          sellingPrice: 0,
          active: true,
        }],
        totalPages: 1,
      }),
    });
  });

  await page.goto('/index.html?workspace=nurse');
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-nurse@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page.locator('#cskLoginGateForm')).toBeHidden();
  await expect(page.locator('a[data-section="pharmacy"]')).toBeVisible();
  await page.locator('a[data-section="pharmacy"]').click();
  await page.locator('#pharmacy [data-pharmacy-tab="pos"]').first().click();

  const queueRows = page.locator('#pharmacyPrescriptionQueueRows tr');
  await expect(queueRows).toHaveCount(2);
  await expect(page.locator('#pharmacyPrescriptionQueueRows')).toContainText('Rx revision 2');
  await expect(page.locator('#pharmacyPrescriptionQueueRows')).not.toContainText('Rx revision 1');
  await queueRows.nth(0).locator('[data-pharmacy-load-prescription]').click();

  const prescriptionRows = page.locator('#pharmacyPosItemsTable tr[data-prescription-row]');
  await expect(prescriptionRows).toHaveCount(4);
  await expect(page.locator('#pharmacyPosPrescriptionNote')).toContainText('Total prescribed items: 4');
  await expect(page.locator('#pharmacyPosItemCount')).toContainText('4 Rx items loaded · 1 billable line');
  await expect(page.locator('#pharmacyPosItemsTable')).toContainText('Selected visit medicine');
  await expect(page.locator('#pharmacyPosItemsTable')).toContainText('Bandage');
  await expect(page.locator('#pharmacyPosItemsTable')).toContainText('₹250');
  await expect(page.locator('#pharmacyPosItemsTable')).toContainText('₹750');
  await expect(page.locator('#pharmacyPosGrandTotal')).toContainText('₹750');
  await expect(page.locator('#pharmacyPosCollect')).toContainText('Collect');
  await expect(page.locator('#pharmacyPosCollect')).toContainText('₹750');
  await expect(page.locator('#pharmacyPosItemsTable')).toContainText('Quantity missing medicine');
  await expect(page.locator('#pharmacyPosItemsTable')).toContainText('Pending Doctor Confirmation — Quantity Required');
  await expect(page.locator('#pharmacyPosItemsTable')).toContainText('Price missing medicine');
  await expect(page.locator('#pharmacyPosItemsTable')).toContainText('Price Required');
  await expect(page.locator('#pharmacyPosItemsTable')).toContainText('Unlinked test injection');
  await expect(prescriptionRows.locator('[data-pos-quantity]')).toHaveCount(1);
  await queueRows.nth(0).locator('[data-pharmacy-load-prescription]').click();
  await expect(prescriptionRows).toHaveCount(4);
});

test('nurses can use restricted workspace and Front Office patient, queue, and intake workflows', async ({ page }) => {
  const api = await mockAuthenticatedClinicApi(page, 'NURSE');
  await page.goto('/index.html?workspace=nurse');

  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-nurse@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();

  await expect(page).toHaveURL(/workspace=nurse#nurse/);
  await expect(page.locator('body')).toHaveClass(/workspace-nurse/);
  await expect(page.locator('#nurse')).toBeVisible();
  await expect(page.locator('a[data-section="finance"]')).toBeHidden();
  await expect(page.locator('a[data-section="billing"]')).toBeHidden();
  await expect(page.locator('a[data-section="team"]')).toBeHidden();
  await expect(page.locator('a[data-section="reports"]')).toBeHidden();
  await expect(page.locator('#nurse')).not.toContainText('Visit billing');
  await page.locator('#workspaceSwitcherToggle').click();
  await expect(page.locator('#adminWorkspaceOption')).toBeHidden();
  await expect(page.locator('#doctorWorkspaceOption')).toBeHidden();
  await expect(page.locator('#frontOfficeWorkspaceOption')).toBeVisible();

  await page.locator('a[data-section="pharmacy"]').click();
  await expect(page.locator('#pharmacy')).toBeVisible();
  await expect(page.locator('#pharmacyInventory')).toBeVisible();
  await expect(page.locator('#pharmacyDashboard')).toBeHidden();
  await expect(page.locator('#pharmacyPos')).toBeHidden();

  await page.evaluate(() => {
    window.location.hash = 'finance';
  });
  await expect(page.locator('#nurse')).toBeVisible();
  await expect(page.locator('#finance')).toBeHidden();

  await page.locator('#frontOfficeWorkspaceOption').click();
  await expect(page.locator('#cskLoginGateTitle')).toHaveText('Front Office + Nurse sign in');
  await expect(page.locator('#cskLoginGateCreate')).toBeHidden();
  await page.locator('#cskLoginGateForm [name="identifier"]').fill('e2e-nurse@example.test');
  await page.locator('#cskLoginGateForm [name="password"]').fill('E2eTestPassword123!');
  await page.locator('#cskLoginGateForm button[type="submit"]').click();
  await expect(page).toHaveURL(/workspace=front-office#patients/);
  await expect(page.locator('body')).toHaveClass(/workspace-front-office/);
  await expect(page.locator('#adminWorkspaceOption')).toBeHidden();
  await expect(page.locator('#doctorWorkspaceOption')).toBeHidden();
  await expect(page.locator('a[data-section="patients"]')).toBeVisible();
  await expect(page.locator('a[data-section="billing"]')).toBeVisible();
  await expect(page.locator('a[data-section="pharmacy"]')).toBeVisible();
  await expect(page.locator('a[data-section="prescriptions"]')).toBeVisible();
  await page.locator('a[data-section="pharmacy"]').click();
  await expect(page.locator('#pharmacy')).toBeVisible();
  await expect(page.locator('#pharmacy .pharmacy-tab[data-pharmacy-tab="pos"]')).toBeVisible();
  await expect(page.locator('#pharmacy .pharmacy-tab[data-pharmacy-tab="inventory"]')).toBeVisible();
  await expect(page.locator('#pharmacy .pharmacy-tab[data-pharmacy-tab="dashboard"]')).toBeHidden();
  await expect(page.locator('#pharmacy .pharmacy-tab[data-pharmacy-tab="sales"]')).toBeHidden();
  await expect(page.locator('#pharmacy .pharmacy-tab[data-pharmacy-tab="orders"]')).toBeHidden();
  await expect(page.locator('#pharmacy .pharmacy-tab[data-pharmacy-tab="purchases"]')).toBeHidden();
  await expect(page.locator('#pharmacy .pharmacy-tab[data-pharmacy-tab="profit"]')).toBeHidden();
  await expect(page.locator('#pharmacy .pharmacy-tab[data-pharmacy-tab="reports"]')).toBeHidden();
  await expect(page.locator('#cskLoginGate')).toBeHidden();
  expect(api.loginRequests).toBe(2);
  expect(api.loginAccessCodes).toEqual([undefined, undefined]);

  await page.locator('a[data-section="appointments"]').click();
  await expect(page.locator('#patientQueueTable')).toContainText('Nurse Workflow Patient');
  await page.locator('#patientQueueTable [data-record-queue-intake]').click();
  await page.locator('#nurseIntakeForm [name="chiefComplaint"]').fill('E2E intake assessment');
  await page.locator('#nurseIntakeForm [name="bloodPressure"]').fill('120/80');
  await page.locator('#nurseIntakeForm [name="temperatureC"]').fill('36.8');
  await page.locator('#nurseIntakeForm [name="pulseBpm"]').fill('72');
  await page.locator('#nurseIntakeForm [name="spo2Percent"]').fill('98');
  await page.locator('#nurseIntakeForm button[type="submit"][value="SUBMITTED"]').click();
  await expect(page.locator('#toast')).toContainText('Nurse intake sent to the doctor worklist.');
  expect(api.nurseIntakePayload).toMatchObject({
    status: 'SUBMITTED',
    chiefComplaint: 'E2E intake assessment',
    bloodPressure: '120/80',
    temperatureC: 36.8,
    pulseBpm: 72,
    spo2Percent: 98,
  });

  await page.locator('a[data-section="patients"]').click();
  await page.locator('#patients .patient-directory-actions [data-open-modal="patientModal"]').click();
  await page.locator('#patientForm [name="firstName"]').fill('Nurse');
  await page.locator('#patientForm [name="lastName"]').fill('Registration');
  await page.locator('#patientForm [name="gender"]').selectOption('Female');
  await page.locator('#patientForm [name="phone"]').fill('9876543211');
  await page.locator('#patientModal .patient-form-footer [data-patient-save-button]').click();
  await expect(page.locator('#patientRegistrationSuccess')).toBeVisible();
  expect(api.patientCreatePayload).toEqual({
    fullName: 'Nurse Registration',
    mobile: '9876543211',
    gender: 'FEMALE',
  });
});

test('short portal routes open the matching workspace', async ({ page }) => {
  await mockUnauthenticatedClinicApi(page);

  await page.goto('/admin');
  await expect(page).toHaveURL(/workspace=front-office#overview/);
  await expect(page.locator('#cskLoginGateForm')).toBeVisible();

  await page.goto('/front-office');
  await expect(page).toHaveURL(/workspace=nurse#nurse/);
  await expect(page.locator('body')).toHaveClass(/workspace-nurse/);

  await page.goto('/doctor');
  await expect(page).toHaveURL(/workspace=doctor#doctor/);

  await page.goto('/login');
  await expect(page.locator('#cskLoginGateForm')).toBeVisible();
});

test('the registration route opens invitation-only staff setup', async ({ page }) => {
  await mockUnauthenticatedClinicApi(page);
  await page.goto('/index.html');
  await expect(page.locator('#cskLoginGateForm')).toBeVisible();
  await page.locator('#cskLoginGateRegister').click();

  await expect(page.locator('#invitationMessage')).toContainText('missing its token');
  await expect(page.locator('#invitationForm')).toBeHidden();
  await expect(page.locator('#cskLoginGateForm')).toHaveCount(0);
});

test('the registration route preserves a one-time invitation token', async ({ page }) => {
  let submittedToken = '';
  await page.route('**/api/staff/invitations/complete', async (route) => {
    const body = route.request().postDataJSON() as { token?: string; password?: string };
    submittedToken = body.token || '';
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ success: true }),
    });
  });

  await page.goto('/register?token=e2e-invitation-token');
  await page.locator('#password').fill('E2eInvitationPassword123!');
  await page.locator('#confirmPassword').fill('MismatchedInvitationPassword123!');
  await page.locator('#invitationForm button').click();
  await expect(page.locator('#invitationMessage')).toHaveText('The passwords do not match.');
  expect(submittedToken).toBe('');

  await page.locator('#confirmPassword').fill('E2eInvitationPassword123!');
  await page.locator('#invitationForm button').click();

  await expect(page.locator('#invitationMessage')).toContainText('Your staff account is active');
  expect(submittedToken).toBe('e2e-invitation-token');
});
