import { test, expect, type Page } from '@playwright/test';
import { fakeBackend, ADMIN } from './helpers/backend';

// Admin work: the appointment review queue (approve / reject, payment gating,
// refunds) and verifying a newly registered doctor.

const PENDING = {
  _id: 'appt-1',
  status: 'pending_admin_review',
  patient_id: { _id: 'p-1', name: 'Jane Patient', dob: '1992-04-12', gender: 'female', contact: { email: 'jane@example.com' } },
  doctor_id: { _id: 'dp-1', specialty: 'Cardiologist', hospital_clinic: 'PIMS', pmdc_number: 'PMDC-001', location: { city: 'Islamabad' }, user_id: { name: 'Dr Sara Ahmed' } },
  requested_slot: { date: '2027-01-04', start_time: '09:00', end_time: '09:30' },
  payment: { required: false, amount: 0, status: 'not_required', method: null },
};

async function reviewQueue(page: Page, appointments: object[]) {
  const api = await fakeBackend(page, { signedInAs: ADMIN });
  let list = appointments;
  api.on('GET', '/api/doctors/specialties', () => ['Cardiologist', 'Neurologist']);
  api.on('GET', '/api/appointments/admin', () => ({ total: list.length, results: list }));
  api.on('PATCH', /^\/api\/appointments\/admin\/[^/]+\/review$/, ({ url, body }) => {
    const id = url.pathname.split('/')[4];
    const status = body.decision === 'approve' ? 'confirmed' : 'rejected';
    const appointment = { ...list.find((a: any) => a._id === id), status };
    list = list.filter((a: any) => a._id !== id);
    return { appointment };
  });
  await page.goto('/admin/appointments');
  return api;
}

test.describe('Appointment review queue', () => {
  test('approving an appointment sends the decision and removes it from the queue', async ({ page }) => {
    const api = await reviewQueue(page, [PENDING]);
    await expect(page.getByText('Jane Patient')).toBeVisible();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Jane Patient')).toHaveCount(0);
    expect(api.calls('PATCH', '/api/appointments/admin/appt-1/review')[0].body).toEqual({ decision: 'approve' });
  });

  test('rejecting needs a reason, which is sent to the server', async ({ page }) => {
    const api = await reviewQueue(page, [PENDING]);
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm Rejection' }).click();
    await expect(page.getByText('Rejection reason is required.')).toBeVisible();
    expect(api.calls('PATCH', '/api/appointments/admin/appt-1/review')).toHaveLength(0);

    await page.getByPlaceholder('Explain why this appointment is being rejected…').fill('Doctor unavailable that week');
    await page.getByRole('button', { name: 'Confirm Rejection' }).click();
    await expect.poll(() => api.calls('PATCH', '/api/appointments/admin/appt-1/review').length).toBe(1);
    expect(api.calls('PATCH', '/api/appointments/admin/appt-1/review')[0].body)
      .toEqual({ decision: 'reject', rejection_reason: 'Doctor unavailable that week' });
  });

  test("a paid consultation can't be approved until the patient has paid", async ({ page }) => {
    const unpaid = { ...PENDING, payment: { required: true, amount: 2500, status: 'unpaid', method: null, due_by: '2027-01-03T10:00:00Z' } };
    await reviewQueue(page, [unpaid]);
    const approve = page.getByRole('button', { name: 'Verify payment & Approve' });
    await expect(approve).toBeDisabled();
    await expect(approve).toHaveAttribute('title', "Waiting for the patient's payment");
  });

  test('a card payment that went through can be verified and approved', async ({ page }) => {
    const paid = { ...PENDING, payment: { required: true, amount: 2500, status: 'paid', method: 'card', card_brand: 'Visa', card_last4: '4242', gateway: 'sandbox', gateway_ref: 'sb_1', paid_at: '2027-01-02T10:00:00Z' } };
    const api = await reviewQueue(page, [paid]);
    await expect(page.getByText(/Visa •••• 4242/)).toBeVisible();
    await page.getByRole('button', { name: 'Verify payment & Approve' }).click();
    await expect.poll(() => api.calls('PATCH', '/api/appointments/admin/appt-1/review').length).toBe(1);
  });
});

test.describe('Verifying a new doctor', () => {
  const DOCTOR_PROFILE = {
    _id: 'dp-9', status: 'pending', specialty: 'Neurologist', sub_specialty: '', pmdc_number: 'PMDC-9999',
    hospital_clinic: 'Shifa International', experience_years: 7, gender: 'female',
    name_as_per_cnic: 'Ayesha Malik', father_name_as_per_cnic: 'Tariq Malik',
    location: { city: 'Islamabad' }, contact: { phone: '0300-1234567', email: 'ayesha@example.com' },
    user_id: { _id: 'u-9', name: 'Dr Ayesha Malik', email: 'ayesha@example.com' },
  };

  async function details(page: Page) {
    const api = await fakeBackend(page, { signedInAs: ADMIN });
    api.on('GET', '/api/doctors/dp-9', () => DOCTOR_PROFILE);
    api.on('PATCH', '/api/doctors/admin/dp-9/verify', ({ body }) => ({
      profile: { ...DOCTOR_PROFILE, status: body.decision === 'approve' ? 'verified' : 'rejected', rejection_reason: body.rejection_reason ?? null },
    }));
    await page.goto('/admin/doctors/dp-9');
    await expect(page.getByText('PMDC-9999').first()).toBeVisible();
    return api;
  }

  test('approve after confirming in the dialog', async ({ page }) => {
    const api = await details(page);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Approve Doctor' })).toBeVisible();
    await page.getByRole('button', { name: 'Approve', exact: true }).last().click();
    await expect.poll(() => api.calls('PATCH', '/api/doctors/admin/dp-9/verify').length).toBe(1);
    expect(api.calls('PATCH', '/api/doctors/admin/dp-9/verify')[0].body).toEqual({ decision: 'approve' });
  });

  test('reject is only possible with a reason', async ({ page }) => {
    const api = await details(page);
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    const confirm = page.getByRole('button', { name: 'Reject', exact: true }).last();
    await expect(confirm).toBeDisabled();
    await page.getByPlaceholder('Write rejection reason…').fill('PMDC number does not match the CNIC name');
    await confirm.click();
    await expect.poll(() => api.calls('PATCH', '/api/doctors/admin/dp-9/verify').length).toBe(1);
    expect(api.calls('PATCH', '/api/doctors/admin/dp-9/verify')[0].body)
      .toEqual({ decision: 'reject', rejection_reason: 'PMDC number does not match the CNIC name' });
  });
});
