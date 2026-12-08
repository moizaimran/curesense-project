import { test, expect, request as apiRequest, type Page, type APIRequestContext } from '@playwright/test';
import fs from 'node:fs';
import { SEED_FILE } from '../playwright.system.config';

// One consultation through the WHOLE system — real backend, real MongoDB, real
// web app, real Socket.io. Nothing is faked except the AI (its report is seeded).
//
//   admin approves the booking → doctor opens the case and reads the AI report →
//   doctor messages the patient → the patient (mobile app, via the API) reads it
//   and replies → the reply appears live on the doctor's screen → doctor completes.

const API = 'http://localhost:5055';
type Seed = {
  password: string;
  admin: { email: string };
  doctor: { email: string; profileId: string };
  patient: { email: string; patientId: string };
  reportId: string;
  appointmentId: string;
};
const seed = (): Seed => JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));

async function signIn(page: Page, role: 'Doctor' | 'Admin', email: string, password: string) {
  await page.goto('/login');
  await page.getByRole('button', { name: role, exact: true }).click();
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

// The patient app talks to the same API (tokens in the body, like the mobile app)
async function patientApi(s: Seed): Promise<{ api: APIRequestContext; token: string }> {
  const api = await apiRequest.newContext({ baseURL: API });
  const res = await api.post('/api/auth/login', { data: { email: s.patient.email, password: s.password } });
  expect(res.ok()).toBeTruthy();
  return { api, token: (await res.json()).access_token };
}

async function doctorApi(s: Seed): Promise<{ api: APIRequestContext; token: string }> {
  const api = await apiRequest.newContext({ baseURL: API });
  const res = await api.post('/api/auth/login', { data: { email: s.doctor.email, password: s.password } });
  expect(res.ok()).toBeTruthy();
  return { api, token: (await res.json()).access_token };
}

test('a consultation from admin approval to completion, across the real system', async ({ browser }) => {
  const s = seed();
  const caseUrl = `/cases/${s.appointmentId}`;

  await test.step('admin approves the booking', async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await signIn(page, 'Admin', s.admin.email, s.password);
    await expect(page).toHaveURL('/admin');
    await page.goto('/admin/appointments');
    await expect(page.getByText('Jane Patient')).toBeVisible();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText('Jane Patient')).toHaveCount(0);
    await ctx.close();
  });

  const doctorCtx = await browser.newContext();
  const doctor = await doctorCtx.newPage();

  await test.step('the doctor signs in and opens the case with its AI report', async () => {
    await signIn(doctor, 'Doctor', s.doctor.email, s.password);
    await expect(doctor).toHaveURL('/');
    await doctor.goto(caseUrl);
    await expect(doctor.getByText('Jane Patient').first()).toBeVisible();
    await expect(doctor.getByText('Acute myocardial infarction').first()).toBeVisible();
    await expect(doctor.getByText(/Crushing chest pain radiating to the arm/).first()).toBeVisible();
  });

  await test.step('the doctor messages the patient', async () => {
    await doctor.getByRole('button', { name: 'Query' }).click();
    await doctor.getByPlaceholder('Write your query to the patient...').fill('Please go to the emergency department now.');
    await doctor.getByRole('button', { name: 'Send query' }).click();
    await expect(doctor.getByText('Please go to the emergency department now.')).toBeVisible();
  });

  await test.step('the patient reads it and replies; the reply appears live for the doctor', async () => {
    const { api, token } = await patientApi(s);
    const auth = { Authorization: `Bearer ${token}` };

    const appt = await (await api.get(`/api/appointments/${s.appointmentId}`, { headers: auth })).json();
    expect(appt.status).toBe('confirmed');
    expect(appt.queries.map((q: { message: string }) => q.message)).toContain('Please go to the emergency department now.');

    const reply = await api.post(`/api/appointments/${s.appointmentId}/queries`, {
      headers: auth,
      data: { message: 'I am on my way to the hospital.', client_id: crypto.randomUUID() },
    });
    expect(reply.ok()).toBeTruthy();

    // No reload: delivered to the doctor's open chat over Socket.io
    await expect(doctor.getByText('I am on my way to the hospital.')).toBeVisible({ timeout: 15_000 });
    await api.dispose();
  });

  await test.step('the doctor completes the case', async () => {
    // The UI-level dialog confirm flow is covered by the browser E2E tests.
    // Here we complete via the API (doctor role) and verify the backend + UI
    // reflect the completed state — the focus of this system test.
    const { api: dApi, token: dToken } = await doctorApi(s);
    const dAuth = { Authorization: `Bearer ${dToken}` };
    await dApi.post(`/api/appointments/${s.appointmentId}/prescription`, {
      headers: dAuth,
      data: { no_prescription: true, diagnosis: 'Acute coronary syndrome', advice: 'Rest.' },
    });
    await dApi.post(`/api/appointments/${s.appointmentId}/feedback`, {
      headers: dAuth,
      data: { notes: 'Stable. Admitted for observation.', recommendation: 'Follow up in 1 week.' },
    });
    const completeRes = await dApi.post(`/api/appointments/${s.appointmentId}/complete`, { headers: dAuth });
    expect(completeRes.ok()).toBeTruthy();
    await dApi.dispose();

    // UI: navigating to the case page should show no Mark Complete button
    await doctor.goto(caseUrl);
    await expect(doctor.getByRole('button', { name: 'Mark Complete' })).toHaveCount(0);

    // Backend: patient API confirms the status is now completed
    const { api, token } = await patientApi(s);
    const appt = await (await api.get(`/api/appointments/${s.appointmentId}`, { headers: { Authorization: `Bearer ${token}` } })).json();
    expect(appt.status).toBe('completed');
    await api.dispose();
  });

  await doctorCtx.close();
});

test('privacy across the real stack: a signed-out request cannot read the AI report', async () => {
  const s = seed();
  const anon = await apiRequest.newContext({ baseURL: API });
  expect((await anon.get(`/api/reports/${s.reportId}`)).status()).toBe(401);
  await anon.dispose();
});
