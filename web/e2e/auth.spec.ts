import { test, expect, type Page } from '@playwright/test';
import { fakeBackend, DOCTOR, ADMIN, PENDING_DOCTOR, REJECTED_DOCTOR } from './helpers/backend';

// Sign-in to the doctor and admin portals, session restore, and route guards.
// The backend is faked (helpers/backend.ts); the real web app runs in Chromium.

async function signIn(page: Page, role: 'Doctor' | 'Admin', email: string, password = 'Secret@123') {
  await page.goto('/login');
  await page.getByRole('button', { name: role, exact: true }).click();
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test.describe('Sign-in page', () => {
  test('shows the doctor/admin switch and a labelled form', async ({ page }) => {
    await fakeBackend(page);
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Doctor', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Admin', exact: true })).toBeVisible();
    await expect(page.getByLabel('Email Address')).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
  });

  test('a wrong password shows the server message and stays on the page', async ({ page }) => {
    const api = await fakeBackend(page);
    await signIn(page, 'Doctor', 'sara@example.com', 'wrong');
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL('/login');
    expect(api.calls('POST', '/api/auth/login')[0].body).toEqual({ email: 'sara@example.com', password: 'wrong' });
  });

  test('a verified doctor lands on the doctor dashboard', async ({ page }) => {
    const api = await fakeBackend(page);
    api.allowLogin(DOCTOR);
    await signIn(page, 'Doctor', DOCTOR.email);
    await expect(page).toHaveURL('/');
  });

  test('an admin lands on the admin dashboard', async ({ page }) => {
    const api = await fakeBackend(page);
    api.allowLogin(ADMIN);
    await signIn(page, 'Admin', ADMIN.email);
    await expect(page).toHaveURL('/admin');
  });

  test('an admin account on the Doctor tab is refused and signed out', async ({ page }) => {
    const api = await fakeBackend(page);
    api.allowLogin(ADMIN);
    await signIn(page, 'Doctor', ADMIN.email);
    await expect(page.getByText('This login is for doctors only')).toBeVisible();
    await expect(page).toHaveURL('/login');
    expect(api.calls('POST', '/api/auth/logout')).toHaveLength(1);
  });

  test('a doctor still waiting for approval is told so and not signed in', async ({ page }) => {
    const api = await fakeBackend(page);
    api.allowLogin(PENDING_DOCTOR);
    await signIn(page, 'Doctor', PENDING_DOCTOR.email);
    await expect(page.getByText(/pending admin verification/i)).toBeVisible();
    await expect(page).toHaveURL('/login');
  });

  test('a rejected doctor is told the application was not approved', async ({ page }) => {
    const api = await fakeBackend(page);
    api.allowLogin(REJECTED_DOCTOR);
    await signIn(page, 'Doctor', REJECTED_DOCTOR.email);
    await expect(page.getByText(/not approved/i)).toBeVisible();
    await expect(page).toHaveURL('/login');
  });
});

test.describe('Sessions and route guards', () => {
  test('signed out: the doctor portal sends you to sign in', async ({ page }) => {
    await fakeBackend(page);
    await page.goto('/');
    await expect(page).toHaveURL('/login');
  });

  test('signed out: the admin portal sends you to sign in', async ({ page }) => {
    await fakeBackend(page);
    await page.goto('/admin/doctors');
    await expect(page).toHaveURL('/login');
  });

  test('a returning admin is signed back in on reload, deep links included', async ({ page }) => {
    await fakeBackend(page, { signedInAs: ADMIN });
    await page.goto('/admin/doctors');
    await expect(page).toHaveURL('/admin/doctors');
    await page.reload();
    await expect(page).toHaveURL('/admin/doctors');
  });

  test('a doctor cannot open the admin portal', async ({ page }) => {
    await fakeBackend(page, { signedInAs: DOCTOR });
    await page.goto('/admin');
    await expect(page).not.toHaveURL(/\/admin/);
  });
});
