import { test, expect } from '@playwright/test';

const viewports = [
  { name: 'mobile-small', width: 320, height: 568 },
  { name: 'mobile-medium', width: 375, height: 667 },
  { name: 'mobile-large', width: 390, height: 844 },
  { name: 'mobile-xl', width: 430, height: 932 },
  { name: 'tablet-portrait', width: 768, height: 1024 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'tablet-landscape', width: 1024, height: 768 },
  { name: 'laptop', width: 1280, height: 800 },
  { name: 'desktop', width: 1440, height: 900 },
];

const routes = [
  { path: '/', name: 'Landing Page' },
  { path: '/login', name: 'Login Page' },
  { path: '/register', name: 'Register Page' },
  { path: '/dashboard', name: 'Dashboard route' },
  { path: '/contracts', name: 'Contracts route' },
  { path: '/contracts/upload', name: 'Contract upload route' },
  { path: '/obligations', name: 'Obligations route' },
  { path: '/reminders', name: 'Reminders route' },
  { path: '/settings', name: 'Settings route' },
];

test('production content security policy permits only the configured app resources', async ({ page }) => {
  const cspViolations: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /content security policy|refused to/i.test(message.text())) {
      cspViolations.push(message.text());
    }
  });

  await page.goto('/');
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(policy).toContain("default-src 'self'");
  expect(policy).toContain("object-src 'none'");
  expect(policy).toContain("script-src 'self'");
  expect(policy).toContain('https://fonts.googleapis.com');
  expect(policy).toContain('https://fonts.gstatic.com');
  expect(cspViolations).toEqual([]);
});

test.describe('Responsive layouts', () => {
  for (const route of routes) {
    for (const viewport of viewports) {
      test(`${route.name} at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(route.path);
        await page.waitForLoadState('networkidle');

        await expect(page.locator('#root')).toBeVisible();
        await expect(page.locator('main, #root').first()).toBeVisible();

        const horizontalOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(horizontalOverflow, 'Page should not overflow horizontally').toBe(false);

        const navigationOverflow = await page.evaluate(() => {
          const nav = document.querySelector('nav[aria-label="Primary"], header');
          return nav ? nav.getBoundingClientRect().right > window.innerWidth + 1 : false;
        });
        expect(navigationOverflow, 'Primary navigation should fit the viewport').toBe(false);
      });
    }
  }
});

test.describe('Mobile navigation', () => {
  test('opens the landing page navigation menu', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');

    const menuButton = page.getByRole('button', { name: 'Toggle menu' });
    await expect(menuButton).toBeVisible();
    await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    await menuButton.click();

    await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('navigation', { name: 'Primary mobile' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Primary mobile' }).getByRole('link', {
        name: 'How it works',
        exact: true,
      }),
    ).toBeVisible();
  });
});

test.describe('Theme preference', () => {
  for (const viewport of viewports) {
    test(`persists the selected theme at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/');

      if (viewport.width < 768) {
        await page.getByRole('button', { name: 'Toggle menu' }).click();
      }

      await page.getByRole('button', { name: 'Set theme to Dark' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(page.getByRole('button', { name: 'Set theme to Dark' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('clauseguard-theme')))
        .toBe('dark');
    });
  }
});
