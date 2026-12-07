import { test, expect, type Page } from '@playwright/test';
import { fakeBackend, DOCTOR } from './helpers/backend';

// A doctor sets the hours they're online on specific days (patients book within
// them), optionally with a patient limit, or marks days off.

const EMPTY = { _id: 'avail-1', doctor_id: 'dp-1', weekly_schedule: [], exceptions: [] };

// A day a few days ahead, as the calendar names it ("Tuesday, 9 December: …")
function upcoming(daysAhead = 3) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const name = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return { iso, name, sameMonth: d.getMonth() === new Date().getMonth() };
}

async function open(page: Page, availability = EMPTY) {
  const api = await fakeBackend(page, { signedInAs: DOCTOR });
  let saved = availability;
  api.on('GET', '/api/doctors/dp-1/availability', () => saved);
  api.on('PATCH', '/api/doctors/me/availability', ({ body }) => { saved = { ...saved, ...body }; return saved; });
  await page.goto('/availability');
  await expect(page.getByRole('heading', { name: 'Availability', level: 1 })).toBeVisible();
  return api;
}

async function pickDay(page: Page, day: ReturnType<typeof upcoming>) {
  if (!day.sameMonth) await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: new RegExp(`^${day.name}:`) }).click();
}

test.describe('Doctor availability', () => {
  test('save online hours with a patient limit for a day', async ({ page }) => {
    const api = await open(page);
    const day = upcoming();
    await pickDay(page, day);
    await page.getByLabel('Start time').fill('10:00');
    await page.getByLabel('End time').fill('14:00');
    await page.getByText('Limit how many patients can book').click();
    await page.getByLabel('Maximum patients').fill('8');
    await page.getByRole('button', { name: 'Save hours for this day' }).click();

    await expect.poll(() => api.calls('PATCH', '/api/doctors/me/availability').length).toBe(1);
    expect(api.calls('PATCH', '/api/doctors/me/availability')[0].body).toEqual({
      exceptions: [{ date: day.iso, available: true, custom_hours: { start_time: '10:00', end_time: '14:00' }, max_patients: 8 }],
    });
    await expect(page.getByRole('button', { name: `${day.name}: 10:00 to 14:00, up to 8 patients` })).toBeVisible();
  });

  test('an end time before the start time is refused', async ({ page }) => {
    const api = await open(page);
    await pickDay(page, upcoming());
    await page.getByLabel('Start time').fill('15:00');
    await page.getByLabel('End time').fill('09:00');
    await page.getByRole('button', { name: 'Save hours for this day' }).click();
    await expect(page.getByText('The end time must be after the start time')).toBeVisible();
    expect(api.calls('PATCH', '/api/doctors/me/availability')).toHaveLength(0);
  });

  test('mark a day as off', async ({ page }) => {
    const api = await open(page);
    const day = upcoming(4);
    await pickDay(page, day);
    await page.getByRole('button', { name: 'Mark this day as off' }).click();
    await expect.poll(() => api.calls('PATCH', '/api/doctors/me/availability').length).toBe(1);
    expect(api.calls('PATCH', '/api/doctors/me/availability')[0].body).toEqual({
      exceptions: [{ date: day.iso, available: false, custom_hours: null, max_patients: null }],
    });
    await expect(page.getByRole('button', { name: `${day.name}: day off` })).toBeVisible();
  });

  test("saving one day keeps the doctor's other days", async ({ page }) => {
    const other = { date: '2099-01-05', available: true, custom_hours: { start_time: '09:00', end_time: '12:00' }, max_patients: null };
    const api = await open(page, { ...EMPTY, exceptions: [other] });
    const day = upcoming(5);
    await pickDay(page, day);
    await page.getByRole('button', { name: 'Mark this day as off' }).click();
    await expect.poll(() => api.calls('PATCH', '/api/doctors/me/availability').length).toBe(1);
    const sent = api.calls('PATCH', '/api/doctors/me/availability')[0].body.exceptions;
    expect(sent).toContainEqual(other);
    expect(sent).toHaveLength(2);
  });
});
