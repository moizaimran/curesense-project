import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fakeBackend, DOCTOR, ADMIN, type PortalUser } from './helpers/backend';

// Automatic accessibility checks (axe, WCAG 2.1 A + AA) on the main pages.
//  · Any violation other than colour contrast fails the test.
//  · Colour contrast is a known design issue (light grey text etc.): each page
//    may not get WORSE than the count measured on 7 Dec 2026. Lower these
//    numbers as the colours are fixed; never raise them.

const CONTRAST_BASELINE: Record<string, number> = {
  '/login': 1,
  '/doctor/signup': 3,
  '/doctor/forgot-password': 0,
  '/': 5,
  '/availability': 8,
  '/admin/appointments': 2,
};

const PAGES: { path: string; user: PortalUser | null }[] = [
  { path: '/login', user: null },
  { path: '/doctor/signup', user: null },
  { path: '/doctor/forgot-password', user: null },
  { path: '/', user: DOCTOR },
  { path: '/availability', user: DOCTOR },
  { path: '/admin/appointments', user: ADMIN },
];

for (const { path, user } of PAGES) {
  test(`${path} has no accessibility violations (contrast within baseline)`, async ({ page }) => {
    const api = await fakeBackend(page, { signedInAs: user });
    api.on('GET', '/api/doctors/dp-1/availability', () => ({ exceptions: [] }));
    api.on('GET', '/api/appointments/doctor', () => []);
    api.on('GET', '/api/appointments/admin', () => ({ total: 0, results: [] }));
    api.on('GET', '/api/doctors/specialties', () => ['Cardiologist']);
    await page.goto(path);
    await page.waitForLoadState('networkidle');

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const describe = (v: (typeof results.violations)[number]) =>
      `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}×, e.g. ${v.nodes[0]?.target.join(' ')})`;

    const other = results.violations.filter((v) => v.id !== 'color-contrast');
    expect(other.map(describe), 'accessibility violations').toEqual([]);

    const contrast = results.violations.find((v) => v.id === 'color-contrast')?.nodes.length ?? 0;
    expect(contrast, `colour-contrast problems on ${path}`).toBeLessThanOrEqual(CONTRAST_BASELINE[path]);
  });
}
