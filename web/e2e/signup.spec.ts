import { test, expect } from '@playwright/test';
import { fakeBackend } from './helpers/backend';

// Doctor registration. The live-selfie step needs a camera, so the full
// submission is covered by the manual test checklist; these tests cover the
// form, the CNIC scan and the lock that keeps "Create Account" disabled.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.describe('Doctor signup page', () => {
  test('shows the registration form with labelled fields', async ({ page }) => {
    await fakeBackend(page);
    await page.goto('/doctor/signup');
    await expect(page.getByRole('heading', { name: 'Create Doctor Account' })).toBeVisible();
    for (const label of ['First Name (as per CNIC) *', 'Last Name (as per CNIC) *', 'Email Address', 'Phone Number', 'PMDC License Number', 'City']) {
      await expect(page.getByLabel(label)).toBeVisible();
    }
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('autocomplete', 'new-password');
    // Dropdowns are named by their labels too (screen readers)
    await expect(page.getByLabel('Specialization *')).toBeVisible();
    await expect(page.getByLabel('Gender')).toBeVisible();
  });

  test('Create Account stays locked until the CNIC and selfie are verified', async ({ page }) => {
    await fakeBackend(page);
    await page.goto('/doctor/signup');
    await expect(page.getByRole('button', { name: 'Create Account' })).toBeDisabled();
    await expect(page.getByText('Upload your CNIC photo to enable registration')).toBeVisible();
  });

  test('uploading a CNIC fills the names from the card and asks for the selfie next', async ({ page }) => {
    const api = await fakeBackend(page);
    api.on('POST', '/api/doctors/verify-cnic', () => ({ name: 'Sara Ahmed Khan', father_name: 'Ahmed Khan', cnic_image_url: '' }));
    await page.goto('/doctor/signup');
    await page.locator('input[type="file"]').first().setInputFiles({ name: 'cnic.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByLabel('First Name (as per CNIC) *')).toHaveValue('Sara');
    await expect(page.getByLabel('Last Name (as per CNIC) *')).toHaveValue('Ahmed Khan');
    await expect(page.getByLabel('Father Name (as per CNIC) *')).toHaveValue('Ahmed Khan');
    await expect(page.getByText('Take your selfie to enable registration')).toBeVisible();
    expect(api.calls('POST', '/api/doctors/verify-cnic')[0].body.cnic_image_base64).toBeTruthy();
  });

  test('an unreadable CNIC lets the doctor type the names', async ({ page }) => {
    const api = await fakeBackend(page);
    api.on('POST', '/api/doctors/verify-cnic', () => ({ status: 422, body: { error: 'Could not read the CNIC — please enter your name manually.' } }));
    await page.goto('/doctor/signup');
    await page.locator('input[type="file"]').first().setInputFiles({ name: 'cnic.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByText('Could not read the CNIC — please enter your name manually.')).toBeVisible();
    await page.getByLabel('First Name (as per CNIC) *').fill('Sara');
    await expect(page.getByLabel('First Name (as per CNIC) *')).toHaveValue('Sara');
  });

  test('"Sign in" goes back to the sign-in page', async ({ page }) => {
    await fakeBackend(page);
    await page.goto('/doctor/signup');
    await page.getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL('/login');
  });
});
