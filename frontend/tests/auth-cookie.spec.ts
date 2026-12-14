import { test, expect } from '@playwright/test';

const testUser = {
  id: '507f1f77bcf86cd799439011',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

test('signs in with an HttpOnly cookie and sends the CSRF token on logout', async ({ page, context }) => {
  let logoutReceivedCsrf: string | undefined;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/auth/me')) {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"No session"}' });
      return;
    }
    if (url.pathname.endsWith('/auth/login')) {
      await context.addCookies([
        { name: 'cg_access', value: 'opaque-test-session', domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' },
        { name: 'cg_csrf', value: 'csrf-test-value', domain: 'localhost', path: '/', httpOnly: false, sameSite: 'Lax' },
      ]);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { user: testUser } }),
      });
      return;
    }
    if (url.pathname.endsWith('/auth/logout')) {
      logoutReceivedCsrf = route.request().headers()['x-csrf-token'];
      await context.clearCookies();
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":null}' });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":[]}' });
  });

  await page.goto('/login');
  await page.getByLabel('Email address').fill(testUser.email);
  await page.getByLabel('Password', { exact: true }).fill('ValidPass123');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('clauseguard.token'))).toBeNull();
  expect(await page.evaluate(() => document.cookie)).toContain('cg_csrf=csrf-test-value');
  expect(await page.evaluate(() => document.cookie)).not.toContain('cg_access=');

  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(logoutReceivedCsrf).toBe('csrf-test-value');
});
