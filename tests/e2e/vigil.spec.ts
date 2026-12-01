import { test, expect } from '@playwright/test';

test.describe('VIGIL Core Routes & Navigation', () => {
  test('renders landing page with VIGIL vision and safety notice', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('VIGIL', { exact: true }).first()).toBeVisible();
    await expect(
      page.getByText(/See the risk\. Prevent the danger\. Protect every journey\./i)
    ).toBeVisible();
    await expect(page.getByText(/Safety & Regulatory Notice/i)).toBeVisible();
  });

  test('navigates between Driver Login, Admin Login, and Company Registration', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByLabel(/Driver ID/i)).toBeVisible();

    await page.getByRole('button', { name: /Fleet Admin/i }).click();
    await expect(page.getByLabel(/Administrator Email/i)).toBeVisible();

    await page.getByRole('link', { name: /Register Company/i }).click();
    await expect(page).toHaveURL(/\/register/);
    await expect(page.getByLabel(/Company Name/i)).toBeVisible();
  });
});
