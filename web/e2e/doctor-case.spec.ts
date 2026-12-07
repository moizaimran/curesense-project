import { test, expect, type Page } from '@playwright/test';
import { fakeBackend, DOCTOR } from './helpers/backend';

// The doctor's main journey: dashboard → open a case → read the AI report →
// message the patient → mark the case complete.

const PATIENT = { _id: 'p-1', name: 'Jane Patient', dob: '1992-04-12', gender: 'female' };
const APPT = {
  _id: 'appt-1',
  status: 'confirmed',
  doctor_viewed: true,
  has_unread_patient_query: false,
  patient_id: PATIENT,
  doctor_id: { _id: 'dp-1', specialty: 'Cardiologist', hospital_clinic: 'PIMS', user_id: { name: DOCTOR.name } },
  report_id: 'rep-1',
  requested_slot: { date: '2027-01-04', start_time: '09:00', end_time: '09:30' },
  queries: [{ _id: 'q-1', sender: 'doctor', message: 'How is the chest pain today?', created_at: '2027-01-04T09:05:00Z', read: true }],
  test_uploads: [],
};
const REPORT = {
  _id: 'rep-1',
  session_id: 's-1',
  patient_id: 'p-1',
  generated_at: '2027-01-03T18:00:00Z',
  emergency_warning: { triggered: true, reason: 'Crushing chest pain radiating to the arm with sweating', message: 'Call 1122 now.' },
  interpreted_diagnoses: [
    { disease: 'Acute myocardial infarction', icdCode: 'I21.9', plausibility: 'likely', clinicalReason: 'Exertional crushing pain with radiation and sweating', patientNote: '' },
  ],
  doctor_report: { patientComplaintSummary: 'Crushing central chest pain for 40 minutes.', ragSummary: 'Findings consistent with acute coronary syndrome.' },
};

async function signedInDoctor(page: Page) {
  const api = await fakeBackend(page, { signedInAs: DOCTOR });
  let appt = { ...APPT };
  api.on('GET', '/api/doctors/dp-1/dashboard-summary', () => ({ total_patients: 1, completed: 0 }));
  api.on('GET', '/api/appointments/doctor', ({ url }) => (url.searchParams.get('status') === 'completed' ? [] : [appt]));
  api.on('GET', '/api/appointments/appt-1', () => appt);
  api.on('GET', '/api/reports/rep-1', () => REPORT);
  api.on('GET', '/api/images/patient/p-1', () => []);
  api.on('GET', '/api/appointments/appt-1/prescription', () => ({ status: 404, body: { error: 'No prescription yet' } }));
  api.on('PATCH', '/api/appointments/appt-1/queries/read', () => ({ ok: true }));
  api.on('POST', '/api/appointments/appt-1/queries', ({ body }) => {
    const query = { _id: 'q-2', sender: 'doctor', message: body.message, created_at: new Date().toISOString(), read: false };
    appt = { ...appt, queries: [...appt.queries, query] };
    return { query };
  });
  api.on('POST', '/api/appointments/appt-1/complete', () => { appt = { ...appt, status: 'completed' }; return { appointment: appt }; });
  return api;
}

test.describe("Doctor's case journey", () => {
  test('an ongoing case on the dashboard opens the case page with the AI report', async ({ page }) => {
    await signedInDoctor(page);
    await page.goto('/');
    await page.getByText('Jane Patient').first().click();
    await expect(page).toHaveURL('/cases/appt-1');
    await expect(page.getByText('Acute myocardial infarction').first()).toBeVisible();
    // The evidence summary sits in a collapsed "References" section
    await page.getByText('Show the medical references this report used').click();
    await expect(page.getByText('Findings consistent with acute coronary syndrome.')).toBeVisible();
    await expect(page.getByText(/Crushing chest pain radiating to the arm/).first()).toBeVisible();
    await expect(page.getByText(/No AI report linked/)).toHaveCount(0);
  });

  test('the doctor sends the patient a message', async ({ page }) => {
    const api = await signedInDoctor(page);
    await page.goto('/cases/appt-1');
    await page.getByRole('button', { name: 'Query' }).click();
    await expect(page.getByText('How is the chest pain today?')).toBeVisible();
    await page.getByPlaceholder('Write your query to the patient...').fill('Please go to the emergency department now.');
    await page.getByRole('button', { name: 'Send query' }).click();
    await expect(page.getByText('Please go to the emergency department now.')).toBeVisible();
    const sent = api.calls('POST', '/api/appointments/appt-1/queries')[0].body;
    expect(sent.message).toBe('Please go to the emergency department now.');
    expect(sent.client_id).toBeTruthy();
  });

  test('the doctor marks the case complete after confirming', async ({ page }) => {
    const api = await signedInDoctor(page);
    await page.goto('/cases/appt-1');
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Mark Complete' }).first().click();
    await expect.poll(() => api.calls('POST', '/api/appointments/appt-1/complete').length).toBe(1);
    await expect(page.getByRole('button', { name: 'Mark Complete' })).toHaveCount(0);
  });

  test('cancelling the confirmation leaves the case open', async ({ page }) => {
    const api = await signedInDoctor(page);
    await page.goto('/cases/appt-1');
    page.once('dialog', (d) => d.dismiss());
    await page.getByRole('button', { name: 'Mark Complete' }).first().click();
    await expect(page.getByRole('button', { name: 'Mark Complete' }).first()).toBeVisible();
    expect(api.calls('POST', '/api/appointments/appt-1/complete')).toHaveLength(0);
  });
});
