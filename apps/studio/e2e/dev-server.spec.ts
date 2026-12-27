import { expect, test } from '@playwright/test';
import { drawR1, row } from './helpers.ts';

// The development server mounts components twice (React StrictMode), which the production build never does.
test('dialogs stay open, and a new project opens, on the development server', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await dialog.getByLabel('Project name').fill('From dev');
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('From dev');
  await drawR1(page);

  await page.getByRole('link', { name: 'Projects' }).click();
  await row(page, 'From dev').getByRole('button', { name: 'Rename' }).click();
  await page.getByRole('dialog').getByLabel('Project name').fill('Renamed');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
  await row(page, 'Renamed').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete project' }).click();
  await expect(page.getByText('No projects yet.')).toBeVisible();
});
