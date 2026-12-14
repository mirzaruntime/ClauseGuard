import { test, expect, type Page } from '@playwright/test';

const testUser = {
  id: '507f1f77bcf86cd799439011',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const uploadedContract = {
  id: '507f1f77bcf86cd799439012',
  ownerId: testUser.id,
  title: 'contract.pdf',
  originalFileName: 'contract.pdf',
  mimeType: 'application/pdf',
  fileSize: 14,
  checksum: 'test-checksum',
  status: 'review',
  parties: [],
  obligationCount: 0,
  processingError: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

interface CapturedUpload {
  csrfToken?: string;
  contentType?: string;
  bodyIncludesFile: boolean;
}

/**
 * Mocks the API. `meCsrfToken` controls whether /auth/me returns a csrfToken
 * in the response body (the cross-origin production path); when omitted, the
 * client must fall back to reading the CSRF cookie.
 */
async function mockApi(page: Page, captured: CapturedUpload, meCsrfToken?: string) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/auth/me')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { user: testUser, ...(meCsrfToken ? { csrfToken: meCsrfToken } : {}) },
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/contracts/upload')) {
      captured.csrfToken = route.request().headers()['x-csrf-token'];
      captured.contentType = route.request().headers()['content-type'];
      captured.bodyIncludesFile = (route.request().postData() ?? '').includes('name="file"');
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { contract: uploadedContract, disclaimer: 'test disclaimer' },
          message: 'Contract uploaded.',
        }),
      });
      return;
    }
    if (/\/contracts\/[^/]+$/.test(url.pathname)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { contract: uploadedContract, obligationSummary: {}, disclaimer: 'test' },
        }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true,"data":[]}' });
  });
}

async function uploadPdf(page: Page) {
  await page.getByLabel('Choose a PDF contract to upload').setInputFiles({
    name: 'contract.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\nfake'),
  });
}

test('reads the __Host-cg_csrf cookie and sends it on the multipart upload', async ({ page, context }) => {
  const captured: CapturedUpload = { bodyIncludesFile: false };
  await context.addCookies([
    {
      name: '__Host-cg_csrf',
      value: 'host-cookie-csrf-value',
      domain: 'localhost',
      path: '/',
      httpOnly: false,
      secure: true,
      sameSite: 'Lax',
    },
  ]);
  await mockApi(page, captured);

  await page.goto('/contracts/upload');
  expect(await page.evaluate(() => document.cookie)).toContain('__Host-cg_csrf=host-cookie-csrf-value');

  await uploadPdf(page);

  await expect(page.getByText(/Analysis complete/)).toBeVisible();
  expect(captured.csrfToken).toBe('host-cookie-csrf-value');
  expect(captured.contentType).toMatch(/^multipart\/form-data; boundary=/);
  expect(captured.bodyIncludesFile).toBe(true);
});

test('cross-origin: sends the csrfToken returned by /auth/me even when no CSRF cookie is readable on the SPA origin', async ({ page }) => {
  const captured: CapturedUpload = { bodyIncludesFile: false };
  await mockApi(page, captured, 'body-csrf-token-value');

  await page.goto('/contracts/upload');
  // Production shape: the API-domain cookie exists for the API request, but
  // document.cookie on the SPA origin cannot see it.
  expect(await page.evaluate(() => document.cookie)).not.toContain('cg_csrf=');

  await uploadPdf(page);

  await expect(page.getByText(/Analysis complete/)).toBeVisible();
  expect(captured.csrfToken).toBe('body-csrf-token-value');
  expect(captured.contentType).toMatch(/^multipart\/form-data; boundary=/);
  expect(captured.bodyIncludesFile).toBe(true);
});
