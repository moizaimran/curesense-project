import { test, expect } from '@playwright/test';
import { fakeBackend } from './helpers/backend';

// Password reset request for doctors (/doctor/forgot-password) and admins.

test.describe('Forgot password', () => {
  test('sends the reset request and shows the server confirmation', async ({ page }) => {
    const api = await fakeBackend(page);
    api.on('POST', '/api/auth/forgot-password', () => ({ message: 'If that email is registered, a reset link is on its way.' }));
    await page.goto('/doctor/forgot-password');
    await page.getByLabel('Email Address').fill('  sara@example.com ');
    await page.getByRole('button', { name: 'Send Reset Link' }).click();
    await expect(page.getByText('If that email is registered, a reset link is on its way.')).toBeVisible();
    expect(api.calls('POST', '/api/auth/forgot-password')[0].body).toEqual({ email: 'sara@example.com' });
  });

  test('shows the server error when the request fails', async ({ page }) => {
    const api = await fakeBackend(page);
    api.on('POST', '/api/auth/forgot-password', () => ({ status: 429, body: { error: 'Too many requests, please try again later.' } }));
    await page.goto('/doctor/forgot-password');
    await page.getByLabel('Email Address').fill('sara@example.com');
    await page.getByRole('button', { name: 'Send Reset Link' }).click();
    await expect(page.getByText('Too many requests, please try again later.')).toBeVisible();
  });

  test('"Back to sign in" returns to the sign-in page', async ({ page }) => {
    await fakeBackend(page);
    await page.goto('/doctor/forgot-password');
    await page.getByRole('link', { name: 'Back to sign in' }).click();
    await expect(page).toHaveURL('/login');
  });

  test('the admin reset page works the same way', async ({ page }) => {
    const api = await fakeBackend(page);
    api.on('POST', '/api/auth/forgot-password', () => ({ message: 'Check your inbox.' }));
    await page.goto('/admin/forgot-password');
    await page.getByLabel(/email/i).first().fill('admin@curesense.com');
    await page.getByRole('button', { name: /send|reset/i }).first().click();
    await expect(page.getByText('Check your inbox.')).toBeVisible();
  });
});
